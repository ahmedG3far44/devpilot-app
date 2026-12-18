import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  Loader2,
  RefreshCw,
  Server,
  Terminal,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, BASE_URL, formatBytes } from "@/lib/api";
import type {
  Deployment,
  EnvVariable,
  Machine,
  ProjectDetailsData,
  ProjectStats,
} from "@/types";
import {
  StatCard,
  StatusBadge,
} from "@/components/admin/widgets";
import { formatDate, formatNumber } from "@/lib/format";

interface AdminProjectDetailResponse {
  project: ProjectDetailsData & {
    webhook_secret?: string;
    repo?: string;
  };
  deployments: Deployment[];
  machine: Machine | null;
  stats: ProjectStats | null;
  webhook: {
    url: string;
    secret?: string;
    auto_deploy: boolean;
    branch: string;
  };
}

export default function AdminProjectDetail() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState<AdminProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showEnv, setShowEnv] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [streaming, setStreaming] = useState(false);
  const sourceRef = useRef<EventSource | null>(null);

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const result = await api<{ data: AdminProjectDetailResponse }>(
        `/admin/projects/${projectId}`,
      );
      setData(result.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    return () => {
      sourceRef.current?.close();
    };
  }, []);

  const toggleAutoDeploy = async (enabled: boolean) => {
    if (!projectId) return;
    setBusy(true);
    try {
      await api(`/admin/projects/${projectId}`, {
        method: "PATCH",
        body: JSON.stringify({ auto_deploy: enabled }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  };

  const refreshStats = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      await api("/admin/stats/refresh", { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Refresh failed");
    } finally {
      setBusy(false);
    }
  };

  const deleteProject = async () => {
    if (!projectId || !data) return;
    if (
      !window.confirm(
        `Remove "${data.project.name}"? This deletes the deployment, nginx site and logs.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api(`/admin/projects/${projectId}`, { method: "DELETE" });
      navigate("/dashboard/projects");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
      setBusy(false);
    }
  };

  const startLogs = () => {
    if (!projectId) return;
    sourceRef.current?.close();
    setLogs(["Connecting..."]);
    setStreaming(true);
    const source = new EventSource(
      `${BASE_URL}/admin/projects/${projectId}/logs/stream`,
      { withCredentials: true },
    );
    sourceRef.current = source;

    source.addEventListener("connected", () => {
      setLogs(["Connected — fetching latest logs..."]);
    });
    source.addEventListener("complete", () => {
      setStreaming(false);
      source.close();
    });
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as {
          message?: string;
          error?: string;
        };
        const line = payload.error ?? payload.message;
        if (line) setLogs((prev) => [...prev, line]);
      } catch {
        if (event.data) setLogs((prev) => [...prev, event.data]);
      }
    };
    source.onerror = () => {
      setStreaming(false);
      source.close();
    };
  };

  const copy = (value: string) => {
    navigator.clipboard?.writeText(value);
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
        {error ?? "Project not found"}
      </div>
    );
  }

  const { project, deployments, machine, stats, webhook } = data;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link to="/dashboard/projects">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to projects
        </Link>
      </Button>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold">{project.name}</h2>
            <StatusBadge status={project.status} />
            <Badge variant="outline" className="font-mono">
              {project.version}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            @{project.username} · {project.type} · branch {project.branch}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {project.production_url ? (
              <a
                href={project.production_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-primary hover:underline"
              >
                {project.production_url}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : (
              <span className="text-muted-foreground">Not deployed yet</span>
            )}
            <a
              href={`https://github.com/${project.username}/${project.name}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-muted-foreground hover:underline"
            >
              <Github className="h-3.5 w-3.5" />
              Repository
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={Boolean(project.auto_deploy)}
              disabled={busy}
              onCheckedChange={toggleAutoDeploy}
            />
            Auto deploy
          </label>
          <Button
            variant="outline"
            size="sm"
            onClick={refreshStats}
            disabled={busy}
          >
            <RefreshCw
              className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`}
            />
            Refresh stats
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive"
            onClick={deleteProject}
            disabled={busy}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Remove
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Traffic"
          value={formatBytes(stats?.bytes ?? project.stats?.bytes ?? 0)}
          hint={`${formatNumber(stats?.requests ?? project.stats?.requests ?? 0)} requests`}
        />
        <StatCard
          label="App size"
          value={formatBytes(stats?.size_bytes ?? project.stats?.size_bytes ?? 0)}
        />
        <StatCard label="Deployments" value={formatNumber(deployments.length)} />
        <StatCard
          label="Last deployed"
          value={formatDate(project.last_deployed_at)}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 flex items-center justify-between text-sm font-semibold">
            <span className="flex items-center gap-2">
              <Server className="h-4 w-4" />
              Deployment target
            </span>
          </h3>
          {machine ? (
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Machine</dt>
                <dd className="font-medium">{machine.name}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Address</dt>
                <dd className="font-mono text-xs">
                  {machine.username}@{machine.host}:{machine.port}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  <StatusBadge status={machine.status} />
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Specs</dt>
                <dd className="text-xs">
                  {machine.specs?.cpu_cores ?? "—"} cores ·{" "}
                  {machine.specs?.ram_mb
                    ? `${(machine.specs.ram_mb / 1024).toFixed(1)} GB RAM`
                    : "— RAM"}{" "}
                  · {machine.specs?.storage_gb ?? "—"} GB disk
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              Using the platform default server.
            </p>
          )}

          <div className="mt-4 border-t border-border pt-3">
            <p className="text-sm font-medium">Webhook</p>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">
                {webhook.url}
              </code>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => copy(webhook.url)}
              >
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
            {webhook.secret && (
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">
                  secret: {showEnv ? webhook.secret : "••••••••••••"}
                </code>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowEnv((prev) => !prev)}
                >
                  {showEnv ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-3 flex items-center justify-between text-sm font-semibold">
            <span>Environment variables</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowEnv((prev) => !prev)}
            >
              {showEnv ? (
                <EyeOff className="mr-1.5 h-3.5 w-3.5" />
              ) : (
                <Eye className="mr-1.5 h-3.5 w-3.5" />
              )}
              {showEnv ? "Hide values" : "Reveal values"}
            </Button>
          </h3>
          {(project.environments ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No environment variables configured.
            </p>
          ) : (
            <div className="space-y-1">
              {(project.environments as EnvVariable[]).map((env, index) => (
                <div
                  key={env.id ?? `${env.key}-${index}`}
                  className="flex items-center justify-between gap-2 rounded border border-border/60 px-2 py-1 font-mono text-xs"
                >
                  <span className="font-semibold">{env.key}</span>
                  <span className="max-w-[55%] truncate text-muted-foreground">
                    {showEnv ? env.value : "••••••••"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Runtime logs</h3>
          <Button
            variant="outline"
            size="sm"
            onClick={startLogs}
            disabled={streaming}
          >
            {streaming ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Terminal className="mr-2 h-4 w-4" />
            )}
            {streaming ? "Streaming..." : "Load logs"}
          </Button>
        </div>
        <ScrollArea className="h-[260px] rounded-xl border border-border bg-muted/30 p-3">
          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Load logs to tail the PM2 and nginx logs for this app.
            </p>
          ) : (
            <pre className="whitespace-pre-wrap font-mono text-xs">
              {logs.join("\n")}
            </pre>
          )}
        </ScrollArea>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold">
          Deployments ({deployments.length})
        </h3>
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Version</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Trigger</TableHead>
                <TableHead>Commit</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {deployments.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={6}
                    className="py-10 text-center text-muted-foreground"
                  >
                    No deployments yet
                  </TableCell>
                </TableRow>
              ) : (
                deployments.map((deployment) => (
                  <TableRow key={deployment._id}>
                    <TableCell className="font-mono text-xs">
                      {deployment.version}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={deployment.status} />
                    </TableCell>
                    <TableCell className="capitalize text-muted-foreground">
                      {deployment.trigger}
                    </TableCell>
                    <TableCell className="max-w-[240px]">
                      <p className="font-mono text-xs">
                        {deployment.commit_sha?.slice(0, 7) ?? "—"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {deployment.last_commit?.message ?? deployment.error ?? ""}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {deployment.duration_ms
                        ? `${(deployment.duration_ms / 1000).toFixed(1)}s`
                        : "—"}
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
