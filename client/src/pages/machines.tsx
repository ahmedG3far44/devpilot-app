import { useEffect, useRef, useState } from "react";
import {
  Server,
  Plus,
  Loader2,
  Trash2,
  PlugZap,
  Cpu,
  MemoryStick,
  HardDrive,
  Terminal,
  CheckCircle2,
  XCircle,
  X,
} from "lucide-react";
import Seo from "@/components/Seo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import type { Machine, MachineAuthType } from "@/types";

const EMPTY_FORM = {
  name: "",
  host: "",
  port: "22",
  username: "",
  authType: "privateKey" as MachineAuthType,
  password: "",
  privateKey: "",
  scriptsPath: "/opt/devpilot/scripts",
};

const STATUS_STYLES: Record<string, string> = {
  ready: "bg-green-500/10 text-green-500 border-green-500/30",
  pending: "bg-muted text-muted-foreground border-border",
  preparing: "bg-amber-500/10 text-amber-500 border-amber-500/30",
  failed: "bg-red-500/10 text-red-500 border-red-500/30",
};

interface MachineTestResult {
  status: "success" | "error";
  message: string;
}

export default function MachinesPage() {
  const [machines, setMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [preparingId, setPreparingId] = useState<string | null>(null);
  const [prepareLogs, setPrepareLogs] = useState<string[]>([]);
  const [testResults, setTestResults] = useState<
    Record<string, MachineTestResult>
  >({});
  const testTimersRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const logRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timers = testTimersRef.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [prepareLogs, preparingId]);

  const loadMachines = async () => {
    try {
      setLoading(true);
      const result = await api<{ data: Machine[] }>("/machine");
      setMachines(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load machines");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMachines();
  }, []);

  const updateField = (field: keyof typeof EMPTY_FORM, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const createMachine = async () => {
    setCreating(true);
    setError(null);
    try {
      await api("/machine", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          host: form.host,
          port: Number(form.port) || 22,
          username: form.username,
          authType: form.authType,
          password: form.authType === "password" ? form.password : undefined,
          privateKey:
            form.authType === "privateKey" ? form.privateKey : undefined,
          scriptsPath: form.scriptsPath,
        }),
      });
      setForm(EMPTY_FORM);
      setShowForm(false);
      await loadMachines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add machine");
    } finally {
      setCreating(false);
    }
  };

  const clearTestResult = (machineId: string) => {
    if (testTimersRef.current[machineId]) {
      clearTimeout(testTimersRef.current[machineId]);
      delete testTimersRef.current[machineId];
    }
    setTestResults((prev) => {
      if (!(machineId in prev)) return prev;
      const next = { ...prev };
      delete next[machineId];
      return next;
    });
  };

  const setTimedTestResult = (
    machineId: string,
    result: MachineTestResult,
  ) => {
    if (testTimersRef.current[machineId]) {
      clearTimeout(testTimersRef.current[machineId]);
    }
    setTestResults((prev) => ({ ...prev, [machineId]: result }));
    testTimersRef.current[machineId] = setTimeout(() => {
      clearTestResult(machineId);
    }, 4000);
  };

  const testMachine = async (machine: Machine) => {
    setTestingId(machine._id);
    clearTestResult(machine._id);
    try {
      const result = await api<{ latency_ms: number }>(
        `/machine/${machine._id}/test`,
        { method: "POST" },
      );
      setTimedTestResult(machine._id, {
        status: "success",
        message: `Connected successfully (${result.latency_ms}ms)`,
      });
    } catch {
      setTimedTestResult(machine._id, {
        status: "error",
        message: "Failed to connect",
      });
    } finally {
      setTestingId(null);
    }
  };

  const prepareMachine = async (machine: Machine) => {
    setPreparingId(machine._id);
    setPrepareLogs([`> Preparing ${machine.name} (${machine.host})...`]);
    setError(null);
    let buffer = "";
    try {
      await streamText(
        `/machine/${machine._id}/prepare`,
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
      await loadMachines();
    } catch (err) {
      setPrepareLogs((prev) => [
        ...prev,
        err instanceof Error ? err.message : "Prepare failed",
      ]);
    } finally {
      setPreparingId(null);
    }
  };

  const deleteMachine = async (machine: Machine) => {
    if (!window.confirm(`Delete machine "${machine.name}"?`)) return;
    try {
      await api(`/machine/${machine._id}`, { method: "DELETE" });
      await loadMachines();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete machine");
    }
  };

  return (
    <div className="container mx-auto my-20 space-y-6">
      <Seo
        title="Deployment Machines"
        description="Connect and prepare your own servers for ProdPilot deployments."
        canonicalPath="/machines"
        noindex
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Machines</h1>
          <p className="mt-1 text-muted-foreground">
            Connect a server over SSH. Prepare installs Git, Nginx, Node.js,
            PM2 and the ProdPilot deploy scripts, then reports its specs.
          </p>
        </div>
        <Button onClick={() => setShowForm(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Add machine
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : machines.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-20 text-center">
          <Server className="mb-4 h-12 w-12 text-muted-foreground/50" />
          <p className="font-medium">No machines yet</p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Add your VPS or dedicated server details, then run Prepare before
            deploying projects to it.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {machines.map((machine) => (
            <MachineCard
              key={machine._id}
              machine={machine}
              preparing={preparingId === machine._id}
              testing={testingId === machine._id}
              testResult={testResults[machine._id] ?? null}
              onDismissTestResult={() => clearTestResult(machine._id)}
              onPrepare={() => prepareMachine(machine)}
              onTest={() => testMachine(machine)}
              onDelete={() => deleteMachine(machine)}
            />
          ))}
        </div>
      )}

      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add machine</DialogTitle>
            <DialogDescription>
              Credentials are encrypted at rest. The user needs sudo access for
              Prepare.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="machine-name">Name</Label>
                <Input
                  id="machine-name"
                  value={form.name}
                  onChange={(e) => updateField("name", e.target.value)}
                  placeholder="prod-vps"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="machine-host">Host / IP</Label>
                <Input
                  id="machine-host"
                  value={form.host}
                  onChange={(e) => updateField("host", e.target.value)}
                  placeholder="203.0.113.10"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="machine-user">SSH user</Label>
                <Input
                  id="machine-user"
                  value={form.username}
                  onChange={(e) => updateField("username", e.target.value)}
                  placeholder="ubuntu"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="machine-port">SSH port</Label>
                <Input
                  id="machine-port"
                  value={form.port}
                  onChange={(e) => updateField("port", e.target.value)}
                  placeholder="22"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Authentication</Label>
              <Select
                value={form.authType}
                onValueChange={(value) =>
                  updateField("authType", value as MachineAuthType)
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
            {form.authType === "password" ? (
              <div className="space-y-1">
                <Label htmlFor="machine-password">Password</Label>
                <Input
                  id="machine-password"
                  type="password"
                  value={form.password}
                  onChange={(e) => updateField("password", e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-1">
                <Label htmlFor="machine-key">Private key (PEM)</Label>
                <textarea
                  id="machine-key"
                  value={form.privateKey}
                  onChange={(e) => updateField("privateKey", e.target.value)}
                  className="min-h-[120px] w-full rounded-md border border-input bg-transparent p-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                />
              </div>
            )}
            <div className="space-y-1">
              <Label htmlFor="machine-scripts">Scripts path</Label>
              <Input
                id="machine-scripts"
                value={form.scriptsPath}
                onChange={(e) => updateField("scriptsPath", e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button
              onClick={createMachine}
              disabled={
                creating ||
                !form.name ||
                !form.host ||
                !form.username ||
                (form.authType === "password"
                  ? !form.password
                  : !form.privateKey)
              }
            >
              {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Add machine
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={prepareLogs.length > 0}
        onOpenChange={(open) => {
          if (!open && !preparingId) setPrepareLogs([]);
        }}
      >
        <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Prepare output
              {preparingId && (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </DialogTitle>
          </DialogHeader>
          <div
            ref={logRef}
            className="h-[min(360px,45vh)] min-h-[180px] w-full min-w-0 overflow-x-hidden overflow-y-auto rounded-md border border-border bg-muted/30 p-3"
          >
            <pre className="break-words whitespace-pre-wrap font-mono text-xs leading-relaxed">
              {prepareLogs.join("\n")}
            </pre>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={!!preparingId}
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

function MachineCard({
  machine,
  preparing,
  testing,
  testResult,
  onDismissTestResult,
  onPrepare,
  onTest,
  onDelete,
}: {
  machine: Machine;
  preparing: boolean;
  testing: boolean;
  testResult: MachineTestResult | null;
  onDismissTestResult: () => void;
  onPrepare: () => void;
  onTest: () => void;
  onDelete: () => void;
}) {
  const specs = machine.specs;
  const ram = specs?.ram_mb
    ? `${(specs.ram_mb / 1024).toFixed(specs.ram_mb >= 1024 ? 1 : 0)} GB`
    : "—";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <Server className="h-4 w-4" />
              {machine.name}
            </CardTitle>
            <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
              {machine.username}@{machine.host}:{machine.port}
            </p>
          </div>
          <Badge
            className={`capitalize ${STATUS_STYLES[machine.status] ?? ""}`}
          >
            {machine.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-border p-2">
            <Cpu className="mx-auto mb-1 h-4 w-4 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">CPU</p>
            <p className="text-sm font-semibold">
              {specs?.cpu_cores ? `${specs.cpu_cores} cores` : "—"}
            </p>
          </div>
          <div className="rounded-md border border-border p-2">
            <MemoryStick className="mx-auto mb-1 h-4 w-4 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">RAM</p>
            <p className="text-sm font-semibold">{ram}</p>
          </div>
          <div className="rounded-md border border-border p-2">
            <HardDrive className="mx-auto mb-1 h-4 w-4 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">Storage</p>
            <p className="text-sm font-semibold">
              {specs?.storage_gb ? `${specs.storage_gb} GB` : "—"}
            </p>
          </div>
        </div>

        {specs && (
          <div className="space-y-0.5 text-xs text-muted-foreground">
            <p>{specs.os ?? "Unknown OS"}</p>
            <p>
              git {specs.git_version ?? "—"} · node {specs.node_version ?? "—"} ·
              npm {specs.npm_version ?? "—"} · nginx{" "}
              {specs.nginx_version ?? "—"} · pm2 {specs.pm2_version ?? "—"}
            </p>
          </div>
        )}

        {machine.last_error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {machine.last_error}
          </p>
        )}

        {machine.prepared_at && (
          <p className="flex items-center gap-1.5 text-xs text-green-600 dark:text-green-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Prepared {new Date(machine.prepared_at).toLocaleString()}
          </p>
        )}

        {testResult && (
          <div
            className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs font-medium ${
              testResult.status === "success"
                ? "border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400"
                : "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0">
              {testResult.status === "success" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="truncate">{testResult.message}</span>
            </span>
            <button
              type="button"
              onClick={onDismissTestResult}
              className="shrink-0 opacity-75 transition-opacity hover:opacity-100 cursor-pointer"
              aria-label="Dismiss connection status"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onPrepare} disabled={preparing}>
            {preparing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Terminal className="mr-2 h-4 w-4" />
            )}
            {machine.status === "ready" ? "Re-prepare" : "Prepare"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={onTest}
            disabled={testing || preparing}
          >
            {testing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <PlugZap className="mr-2 h-4 w-4" />
            )}
            Test SSH
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={onDelete}
            disabled={preparing}
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
