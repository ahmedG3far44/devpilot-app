import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  FolderGit2,
  HardDrive,
  Loader2,
  RefreshCw,
  Rocket,
  Server,
  Users,
  Wifi,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, formatBytes } from "@/lib/api";
import type { AdminOverview } from "@/types";
import {
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/admin/widgets";
import { formatDate, formatNumber } from "@/lib/format";

export default function AdminInsights() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await api<{ data: AdminOverview }>("/admin/overview");
      setOverview(result.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load overview");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refreshStats = async () => {
    setRefreshing(true);
    try {
      await api("/admin/stats/refresh", { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setRefreshing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!overview) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
        {error ?? "Unable to load overview"}
      </div>
    );
  }

  const { totals, deploymentsTrend, trafficByProject, recentDeployments, recentUsers } =
    overview;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Platform insights"
        description="Deployments, live apps, traffic and storage across the platform."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={refreshStats}
            disabled={refreshing}
          >
            <RefreshCw
              className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
            />
            Refresh traffic
          </Button>
        }
      />

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total deployments"
          value={formatNumber(totals.deployments)}
          hint={`${formatNumber(totals.successfulDeployments)} succeeded · ${formatNumber(totals.failedDeployments)} failed`}
          icon={<Rocket className="h-4 w-4" />}
        />
        <StatCard
          label="Live apps"
          value={`${formatNumber(totals.liveProjects)} / ${formatNumber(totals.projects)}`}
          hint="Active projects out of all projects"
          icon={<FolderGit2 className="h-4 w-4" />}
        />
        <StatCard
          label="Total traffic"
          value={formatBytes(totals.trafficBytes)}
          hint={`${formatNumber(totals.requests)} requests`}
          icon={<Wifi className="h-4 w-4" />}
        />
        <StatCard
          label="App storage"
          value={formatBytes(totals.storageBytes)}
          icon={<HardDrive className="h-4 w-4" />}
        />
        <StatCard
          label="Users"
          value={formatNumber(totals.users)}
          hint={`${formatNumber(totals.blockedUsers)} suspended`}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Machines"
          value={`${formatNumber(totals.readyMachines)} / ${formatNumber(totals.machines)}`}
          hint="Ready machines"
          icon={<Server className="h-4 w-4" />}
        />
        <StatCard
          label="Active plans"
          value={formatNumber(totals.activePlans)}
          icon={<Activity className="h-4 w-4" />}
        />
        <StatCard
          label="Success rate"
          value={
            totals.deployments > 0
              ? `${Math.round((totals.successfulDeployments / totals.deployments) * 100)}%`
              : "—"
          }
          hint="Successful deployments"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4 xl:col-span-2">
          <h3 className="text-sm font-semibold">Deployments · last 14 days</h3>
          <div className="mt-3 h-[260px]">
            {deploymentsTrend.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                No deployments yet
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={deploymentsTrend}>
                  <defs>
                    <linearGradient id="deployFill" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor="currentColor"
                        stopOpacity={0.25}
                      />
                      <stop
                        offset="95%"
                        stopColor="currentColor"
                        stopOpacity={0}
                      />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                  <XAxis
                    dataKey="_id"
                    tickFormatter={(value: string) => value.slice(5)}
                    tick={{ fontSize: 11 }}
                    stroke="currentColor"
                    className="text-muted-foreground"
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11 }}
                    stroke="currentColor"
                    className="text-muted-foreground"
                  />
                  <Tooltip
                    contentStyle={{
                      background: "var(--card)",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="total"
                    name="Deployments"
                    stroke="var(--primary)"
                    fill="url(#deployFill)"
                    className="text-primary"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="text-sm font-semibold">Top apps by traffic</h3>
          <div className="mt-3 space-y-2">
            {trafficByProject.length === 0 && (
              <p className="text-sm text-muted-foreground">No traffic data yet</p>
            )}
            {trafficByProject.slice(0, 8).map((project) => (
              <div
                key={project._id}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{project._id}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    @{project.username} · {formatNumber(project.requests)} req ·{" "}
                    {formatBytes(project.size_bytes)}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold">
                  {formatBytes(project.bytes)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="overflow-hidden rounded-xl border border-border bg-card xl:col-span-2">
          <h3 className="border-b border-border px-4 py-3 text-sm font-semibold">
            Recent deployments
          </h3>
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
                    className="py-8 text-center text-muted-foreground"
                  >
                    No deployments yet
                  </TableCell>
                </TableRow>
              ) : (
                recentDeployments.map((deployment) => (
                  <TableRow key={deployment._id}>
                    <TableCell>
                      <p className="font-medium">{deployment.project_name}</p>
                      <p className="text-xs text-muted-foreground">
                        @{deployment.username ?? "unknown"}
                      </p>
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

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Newest users</h3>
            <Link
              to="/dashboard/users"
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </Link>
          </div>
          <div className="space-y-2">
            {recentUsers.map((user) => (
              <Link
                key={user._id}
                to={`/dashboard/users/${user._id}`}
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/30"
              >
                <img
                  src={user.avatar_url}
                  alt={user.username}
                  className="h-8 w-8 rounded-full object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">@{user.username}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(user.createdAt)}
                  </p>
                </div>
                {user.isAdmin && (
                  <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-medium">
                    admin
                  </span>
                )}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
