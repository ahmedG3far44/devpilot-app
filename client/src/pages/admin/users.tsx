import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Search, ShieldCheck, UserX } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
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
import type { AdminUser } from "@/types";
import {
  AdminPagination,
  PageHeader,
  StatusBadge,
} from "@/components/admin/widgets";
import { AdminTableSkeleton } from "@/components/admin/loading";
import { useAdminList } from "@/hooks/useAdminList";
import { formatDate, formatNumber } from "@/lib/format";

export default function AdminUsers() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [role, setRole] = useState("all");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const filters = new URLSearchParams({ status, role, search: search.trim() });
  const { result, setPage, loading, error, reload } = useAdminList<AdminUser>(
    "/admin/users", filters.toString(), search.trim() ? 300 : 0,
  );
  const users = result?.data ?? [];

  const toggleBlocked = async (user: AdminUser) => {
    setBusyId(user._id);
    setActionError(null);
    try {
      await api(`/admin/users/${user._id}`, {
        method: "PATCH",
        body: JSON.stringify({ blocked: !user.blocked }),
      });
      reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Manage users"
        description={`${formatNumber(result?.pagination.total ?? 0)} accounts on the platform.`}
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
            placeholder="Search username, email or name"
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
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="blocked">Suspended</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={role}
          onValueChange={(value) => {
            setRole(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[130px]">
            <SelectValue placeholder="Role" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="admin">Admins</SelectItem>
            <SelectItem value="user">Users</SelectItem>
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
              <TableHead>User</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Projects</TableHead>
              <TableHead>Repos</TableHead>
              <TableHead>Traffic</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <AdminTableSkeleton columns={8} label="Loading users" />
            ) : users.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="py-12 text-center text-muted-foreground"
                >
                  No users match these filters
                </TableCell>
              </TableRow>
            ) : (
              users.map((user) => (
                <TableRow key={user._id}>
                  <TableCell>
                    <Link
                      to={`/dashboard/manageusers/${user._id}`}
                      className="flex items-center gap-3 hover:underline"
                    >
                      <img
                        src={user.avatar_url}
                        alt={user.username}
                        className="h-8 w-8 rounded-full object-cover"
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium">
                          @{user.username}
                          {user.isAdmin && (
                            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                          )}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {user.email ?? user.name}
                        </span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">
                    {typeof user.plan === "object" && user.plan
                      ? user.plan.name
                      : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatNumber(user.projectCount)}
                    <span className="text-muted-foreground">
                      {" "}
                      ({formatNumber(user.liveProjectCount)} live)
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {user.authProvider === "local" ? "—" : user.repositoryCount ?? "Not synced"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatBytes(user.trafficBytes)}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={user.blocked ? "blocked" : "active"} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {formatDate(user.createdAt)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => toggleBlocked(user)}
                      disabled={busyId === user._id}
                    >
                      {busyId === user._id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UserX className="mr-1.5 h-4 w-4" />
                      )}
                      {user.blocked ? "Activate" : "Suspend"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {result && <AdminPagination pagination={result.pagination} loading={loading} onPageChange={setPage} />}
    </div>
  );
}
