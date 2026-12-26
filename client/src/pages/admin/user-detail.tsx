import { AdminPageSkeleton } from "@/components/admin/loading";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Cpu,
  HardDrive,
  MemoryStick,
  Server,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { Switch } from "@/components/ui/switch";
import { api, formatBytes } from "@/lib/api";
import type {
  AdminProject,
  Deployment,
  IUser,
  Machine,
  Plan,
} from "@/types";
import {
  StatCard,
  StatusBadge,
} from "@/components/admin/widgets";
import { formatDate, formatNumber } from "@/lib/format";

interface UserDetailResponse {
  user: IUser;
  projects: AdminProject[];
  machines: Machine[];
  insights: {
    projects: number;
    liveProjects: number;
    deployments: number;
    trafficBytes: number;
    requests: number;
    storageBytes: number;
  };
  recentDeployments: Deployment[];
}

export default function AdminUserDetail() {
  const { userId } = useParams();
  const [data, setData] = useState<UserDetailResponse | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const [detail, planList] = await Promise.all([
        api<{ data: UserDetailResponse }>(`/admin/users/${userId}`),
        api<{ data: Plan[] }>("/admin/plans"),
      ]);
      setData(detail.data);
      setPlans(planList.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load user");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  const updateUser = async (payload: Record<string, unknown>) => {
    if (!userId) return;
    setSaving(true);
    try {
      await api(`/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <AdminPageSkeleton variant="detail" />;

  if (!data) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
        {error ?? "User not found"}
      </div>
    );
  }

  const { user, projects, machines, insights, recentDeployments } = data;
  const planValue =
    typeof user.plan === "object" && user.plan ? user.plan._id : "none";

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/dashboard/manageusers">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to users
        </Link>
      </Button>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <img
            src={user.avatar_url}
            alt={user.username}
            className="h-14 w-14 rounded-full object-cover"
          />
          <div>
            <p className="flex items-center gap-2 text-lg font-semibold">
              @{user.username}
              {user.isAdmin && <ShieldCheck className="h-4 w-4 text-primary" />}
              {user.blocked && <Badge variant="destructive">Suspended</Badge>}
            </p>
            <p className="text-sm text-muted-foreground">
              {user.name} {user.email ? `· ${user.email}` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Joined {formatDate(user.createdAt)} · Last login{" "}
              {formatDate(user.lastLoginAt)}
            </p>
            {user.location && <p className="mt-1 text-xs text-muted-foreground">{user.location}</p>}
            {user.bio && <p className="mt-1 text-sm">{user.bio}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Plan</span>
            <Select
              value={planValue}
              onValueChange={(value) =>
                updateUser({
                  planId: value === "none" ? null : value,
                })
              }
              disabled={saving}
            >
              <SelectTrigger className="w-[150px]">
                <SelectValue placeholder="No plan" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No plan</SelectItem>
                {plans.map((plan) => (
                  <SelectItem key={plan._id} value={plan._id}>
                    {plan.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={!user.blocked}
              disabled={saving}
              onCheckedChange={(checked) =>
                updateUser({ blocked: !checked })
              }
            />
            Active
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={user.isAdmin}
              disabled={saving}
              onCheckedChange={(checked) => updateUser({ isAdmin: checked })}
            />
            Admin
          </label>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Repositories" value={
          user.authProvider === "local" ? "—" : user.repositoryCount ?? "Not synced"
        } />
        <StatCard label="Projects" value={formatNumber(insights.projects)} />
        <StatCard label="Live apps" value={formatNumber(insights.liveProjects)} />
        <StatCard
          label="Deployments"
          value={formatNumber(insights.deployments)}
        />
        <StatCard label="Requests" value={formatNumber(insights.requests)} />
        <StatCard label="Traffic" value={formatBytes(insights.trafficBytes)} />
        <StatCard
          label="Storage"
          value={formatBytes(insights.storageBytes)}
        />
      </div>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Projects</h3>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Traffic</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No projects yet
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
                    <TableCell>
                      <StatusBadge status={project.status} />
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {project.version}
                    </TableCell>
                    <TableCell className="text-sm">
                      {formatBytes(project.stats?.bytes)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {formatBytes(project.stats?.size_bytes)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDate(project.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">Machines</h3>
        {machines.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            This user has not added any machines
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {machines.map((machine) => (
              <div
                key={machine._id}
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2 font-medium">
                    <Server className="h-4 w-4" />
                    {machine.name}
                  </p>
                  <StatusBadge status={machine.status} />
                </div>
                <dl className="mt-3 space-y-1 font-mono text-xs text-muted-foreground">
                  <div className="flex justify-between gap-2">
                    <dt>host</dt>
                    <dd className="text-foreground">
                      {machine.username}@{machine.host}:{machine.port}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>auth</dt>
                    <dd className="truncate text-foreground">
                      {machine.authType === "password"
                        ? `Password ${machine.hasPassword ? "configured" : "missing"}`
                        : `Private key ${machine.hasPrivateKey ? "configured" : "missing"}`}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded border border-border p-1.5">
                    <Cpu className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    {machine.specs?.cpu_cores
                      ? `${machine.specs.cpu_cores} cores`
                      : "—"}
                  </div>
                  <div className="rounded border border-border p-1.5">
                    <MemoryStick className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    {machine.specs?.ram_mb
                      ? `${(machine.specs.ram_mb / 1024).toFixed(1)} GB`
                      : "—"}
                  </div>
                  <div className="rounded border border-border p-1.5">
                    <HardDrive className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    {machine.specs?.storage_gb
                      ? `${machine.specs.storage_gb} GB`
                      : "—"}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Wifi className="h-4 w-4" />
          Recent deployments
        </h3>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Trigger</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentDeployments.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No deployments yet
                  </TableCell>
                </TableRow>
              ) : (
                recentDeployments.map((deployment) => (
                  <TableRow key={deployment._id}>
                    <TableCell className="font-medium">
                      {deployment.project ? (
                        <Link className="hover:underline" to={`/dashboard/projects/${deployment.project}`}>
                          {deployment.project_name}
                        </Link>
                      ) : deployment.project_name}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {deployment.version ?? "—"}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={deployment.status} />
                    </TableCell>
                    <TableCell className="capitalize text-muted-foreground">
                      {deployment.trigger ?? "manual"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDate(deployment.createdAt)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
