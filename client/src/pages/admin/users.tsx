import { useCallback, useEffect, useState } from "react";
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
import type { AdminUser, Paginated } from "@/types";
import {
  PageHeader,
  StatusBadge,
} from "@/components/admin/widgets";
import { formatDate, formatNumber } from "@/lib/format";

export default function AdminUsers() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pagination, setPagination] = useState<Paginated<AdminUser>["pagination"]>(
    { total: 0, page: 1, limit: 20, pages: 1 },
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [role, setRole] = useState("all");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
        status,
        role,
      });
      if (search.trim()) params.set("search", search.trim());
      const result = await api<Paginated<AdminUser>>(
        `/admin/users?${params.toString()}`,
      );
      setUsers(result.data);
      setPagination(result.pagination);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [page, search, status, role]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const toggleBlocked = async (user: AdminUser) => {
    setBusyId(user._id);
    try {
      await api(`/admin/users/${user._id}`, {
        method: "PATCH",
        body: JSON.stringify({ blocked: !user.blocked }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Users"
        description={`${formatNumber(pagination.total)} accounts on the platform.`}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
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

      {error && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Plan</TableHead>
              <TableHead>Projects</TableHead>
              <TableHead>Traffic</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-12 text-center">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" />
                </TableCell>
              </TableRow>
            ) : users.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={7}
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
                      to={`/dashboard/users/${user._id}`}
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

      <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
        <span>
          Page {pagination.page} of {Math.max(pagination.pages, 1)}
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pagination.pages}
            onClick={() => setPage((prev) => prev + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
