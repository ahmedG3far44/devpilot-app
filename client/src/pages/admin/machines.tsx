import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  Cpu,
  HardDrive,
  Loader2,
  MemoryStick,
  PlugZap,
  RefreshCw,
  Server,
  Star,
  Terminal,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, streamText } from "@/lib/api";
import type {
  AdminDefaultMachine,
  Machine,
  ProjectStatus,
  ProjectType,
} from "@/types";
import {
  AdminPagination,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/admin/widgets";
import { AdminMachineCardsSkeleton } from "@/components/admin/loading";
import { MachineFormDialog } from "@/components/admin/MachineFormDialog";
import { useAdminList } from "@/hooks/useAdminList";
import { formatDate, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

interface AdminMachine extends Machine {
  owner?: {
    _id: string;
    username: string;
    name?: string;
    email?: string;
    avatar_url?: string;
    isAdmin?: boolean;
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

const machineGroups = [
  { value: "admin", label: "Admin machines", icon: ShieldCheck },
  { value: "user", label: "User machines", icon: Users },
] as const;
type MachineOwnerGroup = typeof machineGroups[number]["value"];

export default function AdminMachines() {
  const [ownerGroup, setOwnerGroup] = useState<MachineOwnerGroup>("admin");
  const { result, setPage, loading, error: listError, reload } = useAdminList<
    AdminMachine,
    {
      ownerGroup: MachineOwnerGroup;
      totals: { adminMachines: number; userMachines: number; ready: number; assignedProjects: number; defaultProjects: number };
    }
  >("/admin/machines", `owner=${ownerGroup}`);
  const inventory = result?.ownerGroup === ownerGroup ? result : null;
  const inventoryLoading = loading || (!inventory && !listError);
  const machines = inventory?.data ?? [];
  const [loadingDefault, setLoadingDefault] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, { pending: boolean; message?: string }>>({});

  const [defaultMachine, setDefaultMachine] =
    useState<AdminDefaultMachine | null>(null);
  const [inventoryNotice, setInventoryNotice] = useState<string | null>(null);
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
    setLoadingDefault(true);
    try {
      const { data: info } = await api<{ data: AdminDefaultMachine }>("/admin/default-machine");
      setDefaultMachine(info);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the default machine");
    } finally {
      setLoadingDefault(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const testDefault = async () => {
    setTestingDefault(true);
    setDefaultNotice(null);
    try {
      const result = await api<{ latency_ms: number; output: string }>(
        "/admin/default-machine/test",
        { method: "POST" },
      );
      setDefaultNotice(
        `Connected to the default machine in ${result.latency_ms} ms. ${result.output}`,
      );
      await load();
    } catch (err) {
      setDefaultNotice(
        err instanceof Error ? err.message : "Default machine connection failed",
      );
    } finally {
      setTestingDefault(false);
    }
  };

  const prepareDefault = async () => {
    if (!defaultMachine?.configured) return;
    setPreparingDefault(true);
    setDefaultNotice(null);
    setPrepareLogs([
      `> Preparing default server ${defaultMachine.name} (${defaultMachine.host})...`,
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

  const testMachine = async (machine: AdminMachine) => {
    const id = machine._id;
    setTests((previous) => ({ ...previous, [id]: { pending: true } }));
    let message: string;
    try {
      const test = await api<{ latency_ms: number }>(`/admin/machines/${id}/test`, { method: "POST" });
      message = `SSH connected in ${test.latency_ms} ms`;
    } catch (err) {
      message = err instanceof Error ? err.message : "SSH connection failed";
    }
    setTests((previous) => ({ ...previous, [id]: { pending: false, message } }));
  };

  return (
    <div>
      <PageHeader
        title="Machines"
        description="SSH configuration, preparation status, and deployed apps for connected servers."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => { void load(); reload(); }} disabled={loading || loadingDefault || testingDefault || preparingDefault}>
              <RefreshCw className={loading || loadingDefault ? "motion-safe:animate-spin" : undefined} />
              Refresh
            </Button>
            <MachineFormDialog onSaved={() => {
              setInventoryNotice("Machine added to the inventory.");
              setOwnerGroup("admin");
              setPage(1);
              reload();
            }} />
          </>
        }
      />

      {(error || listError) && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error || listError}
        </div>
      )}

      {inventoryNotice && <p role="status" className="mb-4 text-sm text-muted-foreground">{inventoryNotice}</p>}

      {result && <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="Total machines" value={formatNumber(result.totals.adminMachines + result.totals.userMachines)} />
        <StatCard label="Ready" value={formatNumber(result.totals.ready)} />
        <StatCard label="Deployed projects" value={formatNumber(result.totals.assignedProjects)} />
      </div>}

      <div role="group" aria-label="Machine owner" className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-lg border bg-muted/30 p-1">
        {machineGroups.map(({ value, label, icon: Icon }) => (
          <Button
            key={value}
            type="button"
            variant="ghost"
            size="sm"
            aria-pressed={ownerGroup === value}
            className={cn(ownerGroup === value && "bg-background text-foreground shadow-sm")}
            onClick={() => {
              if (ownerGroup === value) return;
              setOwnerGroup(value);
              setPage(1);
            }}
          >
            <Icon aria-hidden="true" />
            {label}
            {result && (
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">
                {formatNumber(value === "admin" ? result.totals.adminMachines : result.totals.userMachines)}
              </span>
            )}
          </Button>
        ))}
      </div>

      {inventoryLoading ? (
        <AdminMachineCardsSkeleton />
      ) : machines.length === 0 ? (
        !listError && (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {ownerGroup === "admin" ? "No admin machines yet." : "No machines added by other users yet."}
          </p>
        )
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {machines.map((machine) => {
            const test = tests[machine._id];
            const hasCredential = machine.authType === "password" ? machine.hasPassword : machine.hasPrivateKey;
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
                    {machine.owner ? (
                      <Link
                        to={`/dashboard/manageusers/${machine.owner._id}`}
                        className="mt-1 inline-flex items-center gap-1.5 text-xs text-primary hover:underline"
                      >
                        <img
                          src={machine.owner.avatar_url}
                          alt={machine.owner.username}
                          className="h-4 w-4 rounded-full object-cover"
                        />
                        @{machine.owner.username}{machine.owner.isAdmin && " · Admin"}
                      </Link>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        {machine.owner_username ? `@${machine.owner_username}` : "Owner unavailable"}
                      </p>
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
                        disabled={Boolean(settingDefaultId) || testingDefault || preparingDefault || loadingDefault}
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

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-2">
                  <span className="text-xs text-muted-foreground">
                    {machine.authType === "password" ? "Password" : "Private key"} {hasCredential ? "configured" : "missing"}
                  </span>
                  <Button variant="outline" size="sm" disabled={test?.pending || !hasCredential}
                    onClick={() => testMachine(machine)}>
                    <PlugZap className="h-4 w-4" />
                    {test?.pending ? "Testing SSH…" : "Test SSH"}
                  </Button>
                  {test?.message && <p role="status" className="w-full text-xs">{test.message}</p>}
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

      {inventory && <AdminPagination pagination={inventory.pagination} loading={inventoryLoading} onPageChange={setPage} />}

      <section aria-labelledby="default-machine-title" className="mt-6 rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="default-machine-title" className="flex items-center gap-2 font-semibold">
              <Server className="size-4" aria-hidden="true" />
              Default deployment machine
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Used for projects with no machine assigned.
            </p>
          </div>
          {defaultMachine && (
            <MachineFormDialog defaultMachine={defaultMachine} onSaved={() => {
              setDefaultNotice("Default deployment machine saved.");
              void load();
            }} disabled={testingDefault || preparingDefault || loadingDefault || Boolean(settingDefaultId)} />
          )}
        </div>

        {defaultNotice && <p role="status" className="mt-3 rounded-lg border bg-muted/40 p-2 text-sm">{defaultNotice}</p>}
        {loadingDefault ? (
          <LoadingStatus label="Loading default machine">
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          </LoadingStatus>
        ) : defaultMachine?.configured ? (
          <>
            <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{defaultMachine.name}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">
                  {defaultMachine.username}@{defaultMachine.host}:{defaultMachine.port}
                </p>
              </div>
              <StatusBadge status={defaultMachine.prepared_at ? "ready" : "pending"} />
            </div>
            <dl className="mt-3 grid gap-3 rounded-lg border bg-muted/20 p-3 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">SSH credential</dt>
                <dd className="mt-1 font-medium">
                  {defaultMachine.authType === "password" ? "Password" : "Private key"}{" "}
                  {(defaultMachine.authType === "password" ? defaultMachine.hasPassword : defaultMachine.hasPrivateKey) ? "configured" : "missing"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Assigned projects</dt>
                <dd className="mt-1 font-medium">{result ? formatNumber(result.totals.defaultProjects) : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Last SSH test</dt>
                <dd className="mt-1 font-medium">{formatDate(defaultMachine.tested_at)}</dd>
              </div>
            </dl>
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              {defaultMachine.prepared_at && <p>Prepared {formatDate(defaultMachine.prepared_at)}</p>}
              {defaultMachine.updated_by_username && <p>Updated by @{defaultMachine.updated_by_username}</p>}
              {defaultMachine.specs && (
                <p>
                  {defaultMachine.specs.cpu_cores ?? "—"} cores ·{" "}
                  {defaultMachine.specs.ram_mb ?? "—"} MB RAM ·{" "}
                  {defaultMachine.specs.storage_gb ?? "—"} GB storage
                </p>
              )}
              {defaultMachine.last_error && <p className="text-destructive">{defaultMachine.last_error}</p>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={testDefault} disabled={testingDefault || preparingDefault || Boolean(settingDefaultId)}>
                {testingDefault ? <Loader2 className="motion-safe:animate-spin" /> : <PlugZap />}
                {testingDefault ? "Testing SSH…" : "Test connection"}
              </Button>
              <Button variant="outline" size="sm" onClick={prepareDefault} disabled={preparingDefault || testingDefault || Boolean(settingDefaultId)}>
                <Terminal />
                Prepare
              </Button>
            </div>
          </>
        ) : defaultMachine && (
          <p className="mt-3 text-sm text-muted-foreground">No default machine configured.</p>
        )}
      </section>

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
            <DialogDescription>Setup progress from the default deployment server.</DialogDescription>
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
