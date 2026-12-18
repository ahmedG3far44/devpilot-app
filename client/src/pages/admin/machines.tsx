import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Cpu,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  MemoryStick,
  PlugZap,
  RefreshCw,
  Save,
  Server,
  Star,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, streamText } from "@/lib/api";
import type {
  AdminDefaultMachine,
  Machine,
  MachineAuthType,
  ProjectStatus,
  ProjectType,
} from "@/types";
import {
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/admin/widgets";
import { formatDate, formatNumber } from "@/lib/format";

interface AdminMachine extends Machine {
  owner?: {
    _id: string;
    username: string;
    name?: string;
    email?: string;
    avatar_url?: string;
    blocked?: boolean;
  } | null;
  projectCount?: number;
  projects?: Array<{
    _id: string;
    name: string;
    username: string;
    type: ProjectType;
    status: ProjectStatus;
    production_url: string;
    version: string;
  }>;
}

const EMPTY_DEFAULT_FORM = {
  name: "Default deployment server",
  host: "",
  port: "22",
  username: "",
  authType: "privateKey" as MachineAuthType,
  secret: "",
  scriptsPath: "/opt/devpilot/scripts",
};

export default function AdminMachines() {
  const [machines, setMachines] = useState<AdminMachine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});

  const [defaultMachine, setDefaultMachine] =
    useState<AdminDefaultMachine | null>(null);
  const [defaultForm, setDefaultForm] = useState(EMPTY_DEFAULT_FORM);
  const [savingDefault, setSavingDefault] = useState(false);
  const [testingDefault, setTestingDefault] = useState(false);
  const [preparingDefault, setPreparingDefault] = useState(false);
  const [prepareLogs, setPrepareLogs] = useState<string[]>([]);
  const [settingDefaultId, setSettingDefaultId] = useState<string | null>(null);
  const [defaultNotice, setDefaultNotice] = useState<string | null>(null);
  const prepareLogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = prepareLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [prepareLogs, preparingDefault]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [machinesResult, defaultResult] = await Promise.all([
        api<{ data: AdminMachine[] }>("/admin/machines"),
        api<{ data: AdminDefaultMachine }>("/admin/default-machine"),
      ]);
      setMachines(machinesResult.data);

      const info = defaultResult.data;
      setDefaultMachine(info);
      if (info.configured) {
        setDefaultForm({
          name: info.name ?? "Default deployment server",
          host: info.host ?? "",
          port: String(info.port ?? 22),
          username: info.username ?? "",
          authType: info.authType ?? "privateKey",
          secret: "",
          scriptsPath: info.scripts_path ?? "/opt/devpilot/scripts",
        });
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load machines");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const updateDefaultField = (
    field: keyof typeof EMPTY_DEFAULT_FORM,
    value: string,
  ) => {
    setDefaultForm((prev) => ({ ...prev, [field]: value }));
  };

  const saveDefault = async () => {
    setSavingDefault(true);
    setError(null);
    setDefaultNotice(null);
    try {
      await api("/admin/default-machine", {
        method: "PUT",
        body: JSON.stringify({
          name: defaultForm.name.trim() || undefined,
          host: defaultForm.host.trim(),
          port: Number(defaultForm.port) || 22,
          username: defaultForm.username.trim(),
          authType: defaultForm.authType,
          password:
            defaultForm.authType === "password"
              ? defaultForm.secret || undefined
              : undefined,
          privateKey:
            defaultForm.authType === "privateKey"
              ? defaultForm.secret || undefined
              : undefined,
          scriptsPath: defaultForm.scriptsPath.trim() || undefined,
        }),
      });
      setDefaultNotice("Default deployment machine saved");
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save default machine",
      );
    } finally {
      setSavingDefault(false);
    }
  };

  const testDefault = async () => {
    setTestingDefault(true);
    setDefaultNotice(null);
    try {
      const result = await api<{ latency_ms: number; output: string }>(
        "/admin/default-machine/test",
        { method: "POST" },
      );
      setDefaultNotice(
        `Connected to the default machine in ${result.latency_ms}ms — ${result.output}`,
      );
    } catch (err) {
      setDefaultNotice(
        err instanceof Error ? err.message : "Default machine connection failed",
      );
    } finally {
      setTestingDefault(false);
    }
  };

  const prepareDefault = async () => {
    setPreparingDefault(true);
    setDefaultNotice(null);
    setPrepareLogs([
      `> Preparing default server ${defaultForm.name} (${defaultForm.host})...`,
    ]);
    let buffer = "";
    try {
      await streamText(
        "/admin/default-machine/prepare",
        { method: "POST" },
        (chunk) => {
          buffer += chunk;
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          if (lines.length > 0) {
            setPrepareLogs((prev) => [...prev, ...lines]);
          }
        },
      );
      if (buffer.trim()) {
        setPrepareLogs((prev) => [...prev, buffer]);
      }
      await load();
    } catch (err) {
      setPrepareLogs((prev) => [
        ...prev,
        err instanceof Error ? err.message : "Prepare failed",
      ]);
    } finally {
      setPreparingDefault(false);
    }
  };

  const promoteToDefault = async (machine: AdminMachine) => {
    setSettingDefaultId(machine._id);
    setError(null);
    setDefaultNotice(null);
    try {
      await api(`/admin/machines/${machine._id}/set-default`, {
        method: "POST",
      });
      setDefaultNotice(
        `Default deployment machine updated to ${machine.name} (${machine.username}@${machine.host}:${machine.port})`,
      );
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to set machine as default",
      );
    } finally {
      setSettingDefaultId(null);
    }
  };

  const ready = machines.filter((machine) => machine.status === "ready").length;
  const totalProjects = machines.reduce(
    (sum, machine) => sum + (machine.projectCount ?? 0),
    0,
  );

  return (
    <div>
      <PageHeader
        title="Machines"
        description="Every server connected by users, with credentials and prepared specs."
        actions={
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw
              className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      {error && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <section className="mb-6 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-medium">
              <KeyRound className="h-4 w-4" />
              Default deployment machine
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Used whenever a user deploys without selecting their own machine.
              Only admins can add or change these SSH details. Choose password
              or private-key authentication — the stored credential for that
              method is the only one used to connect.
            </p>
          </div>
          <span
            className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
              defaultMachine?.configured
                ? "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400"
                : "border-border bg-muted text-muted-foreground"
            }`}
          >
            {defaultMachine?.configured
              ? `Configured · ${
                  defaultMachine.authType === "password"
                    ? "password"
                    : "private key"
                }`
              : "Not configured"}
          </span>
        </div>

        {defaultNotice && (
          <p className="mt-3 rounded-lg border border-border bg-muted/40 p-2 text-sm">
            {defaultNotice}
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="default-name">Label</Label>
            <Input
              id="default-name"
              value={defaultForm.name}
              onChange={(event) =>
                updateDefaultField("name", event.target.value)
              }
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="default-host">Host / IP</Label>
            <Input
              id="default-host"
              value={defaultForm.host}
              onChange={(event) =>
                updateDefaultField("host", event.target.value)
              }
              placeholder="203.0.113.10"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="default-user">SSH user</Label>
            <Input
              id="default-user"
              value={defaultForm.username}
              onChange={(event) =>
                updateDefaultField("username", event.target.value)
              }
              placeholder="ubuntu"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="default-port">SSH port</Label>
            <Input
              id="default-port"
              value={defaultForm.port}
              onChange={(event) =>
                updateDefaultField("port", event.target.value)
              }
            />
          </div>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="space-y-1">
            <Label>Authentication</Label>
            <Select
              value={defaultForm.authType}
              onValueChange={(value) =>
                updateDefaultField("authType", value as MachineAuthType)
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="privateKey">SSH private key</SelectItem>
                <SelectItem value="password">Password</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="default-secret">
              {defaultForm.authType === "password"
                ? "Password"
                : "Private key (PEM)"}
            </Label>
            {defaultForm.authType === "password" ? (
              <Input
                id="default-secret"
                type="password"
                autoComplete="new-password"
                value={defaultForm.secret}
                onChange={(event) =>
                  updateDefaultField("secret", event.target.value)
                }
                placeholder={
                  defaultMachine?.configured
                    ? "Leave blank to keep the stored password"
                    : "Required"
                }
              />
            ) : (
              <textarea
                id="default-secret"
                value={defaultForm.secret}
                onChange={(event) =>
                  updateDefaultField("secret", event.target.value)
                }
                className="min-h-[88px] w-full rounded-md border border-input bg-transparent p-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder={
                  defaultMachine?.configured
                    ? "Leave blank to keep the stored private key"
                    : "-----BEGIN OPENSSH PRIVATE KEY-----"
                }
              />
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1 space-y-1">
            <Label htmlFor="default-scripts">Scripts path</Label>
            <Input
              id="default-scripts"
              value={defaultForm.scriptsPath}
              onChange={(event) =>
                updateDefaultField("scriptsPath", event.target.value)
              }
            />
          </div>
          <div className="flex gap-2">
            <Button
              onClick={saveDefault}
              disabled={
                savingDefault ||
                !defaultForm.host.trim() ||
                !defaultForm.username.trim() ||
                (!defaultForm.secret && !defaultMachine?.configured)
              }
            >
              {savingDefault ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              Save default machine
            </Button>
            <Button
              variant="outline"
              onClick={testDefault}
              disabled={
                testingDefault || preparingDefault || !defaultMachine?.configured
              }
            >
              {testingDefault ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <PlugZap className="mr-2 h-4 w-4" />
              )}
              Test connection
            </Button>
            <Button
              variant="outline"
              onClick={prepareDefault}
              disabled={
                preparingDefault || testingDefault || !defaultMachine?.configured
              }
            >
              {preparingDefault ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Terminal className="mr-2 h-4 w-4" />
              )}
              Prepare
            </Button>
          </div>
        </div>

        {defaultMachine?.configured && (
          <p className="mt-3 text-xs text-muted-foreground">
            Current credential:{" "}
            <span className="font-mono">{defaultMachine.secret_masked}</span>
            {defaultMachine.tested_at &&
              ` · tested ${formatDate(defaultMachine.tested_at)}`}
            {defaultMachine.updated_by_username &&
              ` · updated by @${defaultMachine.updated_by_username}`}
          </p>
        )}
        {defaultMachine?.last_error && (
          <p className="mt-2 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
            {defaultMachine.last_error}
          </p>
        )}
      </section>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Machines" value={formatNumber(machines.length)} />
        <StatCard label="Ready" value={formatNumber(ready)} />
        <StatCard label="Deployed projects" value={formatNumber(totalProjects)} />
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : machines.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No machines have been added yet.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {machines.map((machine) => {
            const show = revealed[machine._id];
            const secret =
              machine.authType === "password"
                ? machine.password
                : machine.privateKey;
            const isCurrentDefault =
              Boolean(defaultMachine?.configured) &&
              defaultMachine?.host === machine.host &&
              defaultMachine?.port === machine.port &&
              defaultMachine?.username === machine.username;
            return (
              <div
                key={machine._id}
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 font-medium">
                      <Server className="h-4 w-4" />
                      {machine.name}
                      {isCurrentDefault && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-green-500/30 bg-green-500/10 px-2 py-0.5 text-[10px] font-medium text-green-600 dark:text-green-400">
                          <Check className="h-3 w-3" />
                          Default
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {machine.username}@{machine.host}:{machine.port}
                    </p>
                    {machine.owner && (
                      <Link
                        to={`/dashboard/users/${machine.owner._id}`}
                        className="mt-1 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                      >
                        <img
                          src={machine.owner.avatar_url}
                          alt={machine.owner.username}
                          className="h-4 w-4 rounded-full object-cover"
                        />
                        @{machine.owner.username}
                      </Link>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 text-right">
                    <StatusBadge status={machine.status} />
                    <p className="text-xs text-muted-foreground">
                      {formatNumber(machine.projectCount ?? 0)} projects
                    </p>
                    {!isCurrentDefault && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-1 h-7 text-xs"
                        disabled={settingDefaultId === machine._id}
                        onClick={() => promoteToDefault(machine)}
                      >
                        {settingDefaultId === machine._id ? (
                          <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                        ) : (
                          <Star className="mr-1.5 h-3 w-3" />
                        )}
                        Set as default
                      </Button>
                    )}
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-border/60 bg-muted/30 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {machine.authType === "password"
                        ? "Password"
                        : "Private key"}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      onClick={() =>
                        setRevealed((prev) => ({
                          ...prev,
                          [machine._id]: !prev[machine._id],
                        }))
                      }
                      title={show ? "Hide credential" : "Reveal credential"}
                    >
                      {show ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </div>
                  <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px]">
                    {show
                      ? secret || "(not stored)"
                      : machine.authType === "password"
                        ? machine.password_masked
                        : machine.privateKey_masked}
                  </pre>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded border border-border p-1.5">
                    <Cpu className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    <p className="mt-0.5">
                      {machine.specs?.cpu_cores
                        ? `${machine.specs.cpu_cores} cores`
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded border border-border p-1.5">
                    <MemoryStick className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    <p className="mt-0.5">
                      {machine.specs?.ram_mb
                        ? `${(machine.specs.ram_mb / 1024).toFixed(1)} GB`
                        : "—"}
                    </p>
                  </div>
                  <div className="rounded border border-border p-1.5">
                    <HardDrive className="mx-auto h-3.5 w-3.5 text-muted-foreground" />
                    <p className="mt-0.5">
                      {machine.specs?.storage_gb
                        ? `${machine.specs.storage_gb} GB`
                        : "—"}
                    </p>
                  </div>
                </div>

                <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                  <p>{machine.specs?.os ?? "Unknown OS"}</p>
                  <p>
                    git {machine.specs?.git_version ?? "—"} · node{" "}
                    {machine.specs?.node_version ?? "—"} · nginx{" "}
                    {machine.specs?.nginx_version ?? "—"} · pm2{" "}
                    {machine.specs?.pm2_version ?? "—"}
                  </p>
                  {machine.prepared_at && (
                    <p>Prepared {formatDate(machine.prepared_at)}</p>
                  )}
                  {machine.last_error && (
                    <p className="text-destructive">{machine.last_error}</p>
                  )}
                </div>

                {machine.projects && machine.projects.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {machine.projects.map((project) => (
                      <Link
                        key={project._id}
                        to={`/dashboard/projects/${project._id}`}
                        className="rounded-full border border-border px-2 py-0.5 text-xs hover:bg-accent/40"
                      >
                        {project.name}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog
        open={prepareLogs.length > 0}
        onOpenChange={(open) => {
          if (!open && !preparingDefault) setPrepareLogs([]);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Prepare default machine output
              {preparingDefault && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </DialogTitle>
          </DialogHeader>
          <div
            ref={prepareLogRef}
            className="h-[min(360px,45vh)] min-h-[180px] w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-border bg-muted/30 p-3"
          >
            <pre className="break-words whitespace-pre-wrap font-mono text-xs leading-relaxed">
              {prepareLogs.join("\n")}
            </pre>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={preparingDefault}
              onClick={() => setPrepareLogs([])}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
