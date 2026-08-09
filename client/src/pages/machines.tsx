import { useEffect, useRef, useState } from "react";
import Seo from "@/components/Seo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMachines } from "@/context/machines/MachinesContext";
import {
  Server,
  Plus,
  Trash2,
  Wrench,
  PlugZap,
  Cpu,
  MemoryStick,
  HardDrive,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";
import type {
  CreateMachineBody,
  Machine,
  MachineAuthMethod,
} from "@/types";

const getStatusBadge = (status: Machine["status"]) => {
  const config = {
    ready: {
      className: "bg-emerald-700 text-emerald-100 border border-emerald-600",
      label: "Ready",
    },
    preparing: {
      className: "bg-blue-700 text-blue-100 border border-blue-600",
      label: "Preparing",
    },
    not_prepared: {
      className: "bg-amber-700 text-amber-100 border border-amber-600",
      label: "Not Prepared",
    },
    failed: {
      className: "bg-rose-700 text-rose-100 border border-rose-600",
      label: "Failed",
    },
  };
  const conf = config[status] || config.not_prepared;
  return (
    <Badge variant="secondary" className={conf.className}>
      {conf.label}
    </Badge>
  );
};

const formatStorage = (mb?: number) =>
  mb === undefined || isNaN(mb)
    ? "N/A"
    : mb >= 1024
      ? `${(mb / 1024).toFixed(1)} GB`
      : `${mb} MB`;

const MachinesPage = () => {
  const {
    machines,
    loading,
    error,
    fetchMachines,
    addMachine,
    testMachine,
    prepareMachine,
    deleteMachine,
  } = useMachines();

  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [testBusy, setTestBusy] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    id: string;
    ok: boolean;
    message: string;
  } | null>(null);

  const [preparingId, setPreparingId] = useState<string | null>(null);
  const [prepareLogs, setPrepareLogs] = useState<string[]>([]);
  const [prepareDone, setPrepareDone] = useState(false);
  const logsRef = useRef<HTMLDivElement>(null);

  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Add machine form state
  const [form, setForm] = useState({
    name: "",
    host: "",
    ssh_user: "root",
    ssh_port: "22",
    auth_method: "password" as MachineAuthMethod,
    password: "",
    private_key: "",
  });
  const [testInDialog, setTestInDialog] = useState<{
    busy: boolean;
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    fetchMachines();
  }, [fetchMachines]);

  useEffect(() => {
    if (logsRef.current) {
      logsRef.current.scrollTop = logsRef.current.scrollHeight;
    }
  }, [prepareLogs]);

  const handleAddMachine = async () => {
    setAddError(null);
    const payload: CreateMachineBody = {
      name: form.name.trim(),
      host: form.host.trim(),
      ssh_user: form.ssh_user.trim(),
      ssh_port: parseInt(form.ssh_port, 10) || 22,
      auth_method: form.auth_method,
      ...(form.auth_method === "password"
        ? { password: form.password }
        : { private_key: form.private_key }),
    };

    if (!payload.name || !payload.host || !payload.ssh_user) {
      setAddError("Name, Host and SSH user are required");
      return;
    }

    setAdding(true);
    try {
      await addMachine(payload);
      setAddOpen(false);
      setForm({
        name: "",
        host: "",
        ssh_user: "root",
        ssh_port: "22",
        auth_method: "password",
        password: "",
        private_key: "",
      });
      setTestInDialog(null);
    } catch (err) {
      setAddError(
        err instanceof Error ? err.message : "Failed to add machine",
      );
    } finally {
      setAdding(false);
    }
  };

  const handleTestInDialog = async () => {
    setTestInDialog({ busy: true, ok: false, message: "Connecting..." });
    try {
      const payload: CreateMachineBody = {
        name: form.name.trim() || "test",
        host: form.host.trim(),
        ssh_user: form.ssh_user.trim(),
        ssh_port: parseInt(form.ssh_port, 10) || 22,
        auth_method: form.auth_method,
        ...(form.auth_method === "password"
          ? { password: form.password }
          : { private_key: form.private_key }),
      };
      const config = {
        ...payload,
        credential:
          form.auth_method === "password"
            ? form.password
            : form.private_key,
      };
      if (!config.host || !config.credential.trim()) {
        throw new Error("Host and credential are required");
      }
      const response = await fetch(
        `${import.meta.env.VITE_BASE_URL}/machine/test-connection`,
        {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            host: config.host,
            ssh_user: config.ssh_user,
            ssh_port: config.ssh_port,
            auth_method: form.auth_method,
            credential: config.credential,
          }),
        },
      );
      const payloadRes = await response.json();
      if (!response.ok) {
        throw new Error(
          payloadRes?.details || payloadRes?.error || "Connection failed",
        );
      }
      setTestInDialog({ busy: false, ok: true, message: "Connected!" });
    } catch (err) {
      setTestInDialog({
        busy: false,
        ok: false,
        message:
          err instanceof Error ? err.message : "Connection failed",
      });
    }
  };

  const handleTest = async (machine: Machine) => {
    setTestBusy(machine._id);
    setTestResult(null);
    try {
      await testMachine(machine._id);
      setTestResult({ id: machine._id, ok: true, message: "Connected!" });
    } catch (err) {
      setTestResult({
        id: machine._id,
        ok: false,
        message:
          err instanceof Error ? err.message : "Connection failed",
      });
    } finally {
      setTestBusy(null);
    }
  };

  const handlePrepare = async (machine: Machine) => {
    setPreparingId(machine._id);
    setPrepareLogs([]);
    setPrepareDone(false);
    try {
      const result = await prepareMachine(machine._id, (line) =>
        setPrepareLogs((prev) => [...prev, line]),
      );
      setPrepareDone(result.success);
    } catch {
      setPrepareDone(false);
    } finally {
      setPreparingId(null);
    }
  };

  const handleDelete = async (machine: Machine) => {
    setDeletingId(machine._id);
    try {
      await deleteMachine(machine._id);
    } catch (err) {
      setTestResult({
        id: machine._id,
        ok: false,
        message: err instanceof Error ? err.message : "Failed to delete",
      });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="min-h-screen px-3 py-4 sm:px-4 sm:py-6 lg:px-6 lg:py-12">
      <Seo title="Deploy Servers" description="Manage your VPS servers" />
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl lg:text-4xl">
              Deploy Servers
            </h1>
            <p className="mt-1 text-sm sm:text-base text-muted-foreground">
              Connect your own VPS or use DevPilot's infrastructure
            </p>
          </div>
          <Button onClick={() => setAddOpen(true)} disabled={!!preparingId}>
            <Plus size={16} />
            Add Machine
          </Button>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
            <AlertCircle size={20} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : machines.length === 0 ? (
          <Card className="py-16 text-center">
            <CardContent>
              <Server className="mx-auto mb-4 h-10 w-10 text-muted-foreground" />
              <p className="text-lg font-semibold">No machines yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Add your own VPS to deploy apps on your infrastructure
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {machines.map((machine) => (
              <Card key={machine._id} className="overflow-hidden">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="rounded-lg bg-muted p-2">
                        {machine.is_platform ? (
                          <ShieldCheck
                            size={20}
                            className="text-blue-500"
                          />
                        ) : (
                          <Server size={20} className="text-muted-foreground" />
                        )}
                      </div>
                      <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                          {machine.name}
                          {machine.is_platform && (
                            <Badge variant="outline">DevPilot</Badge>
                          )}
                        </CardTitle>
                        <CardDescription className="font-mono text-xs">
                          {machine.ssh_user}@{machine.host}:{machine.ssh_port}
                        </CardDescription>
                      </div>
                    </div>
                    {getStatusBadge(machine.status)}
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex items-center gap-1.5 rounded-lg border p-2 text-xs">
                      <Cpu size={14} className="text-muted-foreground" />
                      <span className="font-medium">
                        {machine.resources?.cpus ?? "N/A"} CPUs
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-lg border p-2 text-xs">
                      <MemoryStick size={14} className="text-muted-foreground" />
                      <span className="font-medium">
                        {machine.resources?.ram_mb
                          ? `${(machine.resources.ram_mb / 1024).toFixed(1)} GB`
                          : "N/A"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 rounded-lg border p-2 text-xs">
                      <HardDrive size={14} className="text-muted-foreground" />
                      <span className="font-medium">
                        {formatStorage(machine.resources?.storage_mb)}
                      </span>
                    </div>
                  </div>

                  {machine.resources?.info && (
                    <div className="space-y-1 rounded-lg border p-2 text-xs text-muted-foreground">
                      {machine.resources.info.os && (
                        <p className="truncate">
                          <span className="font-semibold text-foreground">
                            OS:
                          </span>{" "}
                          {machine.resources.info.os}
                        </p>
                      )}
                      {machine.resources.info.cpu?.model && (
                        <p className="truncate">
                          <span className="font-semibold text-foreground">
                            CPU:
                          </span>{" "}
                          {machine.resources.info.cpu.model}
                        </p>
                      )}
                      {machine.resources.info.software &&
                        (machine.resources.info.software.node ||
                          machine.resources.info.software.pm2 ||
                          machine.resources.info.software.nginx) && (
                          <p className="truncate">
                            <span className="font-semibold text-foreground">
                              Stack:
                            </span>{" "}
                            node{" "}
                            {machine.resources.info.software.node || "N/A"}
                            {" · "}pm2{" "}
                            {machine.resources.info.software.pm2 || "N/A"}
                            {" · "}nginx{" "}
                            {machine.resources.info.software.nginx || "N/A"}
                          </p>
                        )}
                    </div>
                  )}

                  {testResult?.id === machine._id && (
                    <p
                      className={`text-xs font-medium ${testResult.ok ? "text-emerald-600" : "text-rose-600"}`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2
                          size={14}
                          className="mr-1 inline"
                        />
                      ) : (
                        <AlertCircle size={14} className="mr-1 inline" />
                      )}
                      {testResult.message}
                    </p>
                  )}

                  {preparingId === machine._id && (
                    <div className="rounded-lg border bg-zinc-950 p-3 dark:bg-black/40">
                      <p className="mb-2 text-xs font-semibold text-zinc-400">
                        Installing dependencies...
                      </p>
                      <div
                        ref={logsRef}
                        className="max-h-48 overflow-y-auto space-y-0.5 font-mono text-[11px] leading-relaxed text-zinc-300"
                      >
                        {prepareLogs.map((line, i) => (
                          <p key={i}>{line}</p>
                        ))}
                      </div>
                      {prepareDone && (
                        <p className="mt-2 text-xs font-semibold text-emerald-400">
                          Installation complete
                        </p>
                      )}
                    </div>
                  )}

                  {!machine.is_platform && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={preparingId === machine._id}
                        onClick={() => handleTest(machine)}
                      >
                        {testBusy === machine._id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <PlugZap size={14} />
                        )}
                        Test
                      </Button>
                      {machine.status !== "ready" && (
                        <Button
                          size="sm"
                          disabled={
                            preparingId === machine._id ||
                            machine.status === "preparing"
                          }
                          onClick={() => handlePrepare(machine)}
                        >
                          <Wrench size={14} />
                          {machine.status === "preparing"
                            ? "Preparing..."
                            : "Prepare"}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={deletingId === machine._id}
                        onClick={() => handleDelete(machine)}
                      >
                        <Trash2 size={14} />
                        Delete
                      </Button>
                    </div>
                  )}

                  {machine.is_platform && (
                    <p className="text-xs text-muted-foreground">
                      DevPilot-managed infrastructure. Always ready.
                    </p>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Add Machine Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Your VPS</DialogTitle>
            <DialogDescription>
              Provide SSH connection details. We will verify the connection
              and install the required dependencies.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label htmlFor="machine-name">Name</Label>
              <Input
                id="machine-name"
                placeholder="My production VPS"
                value={form.name}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, name: e.target.value }))
                }
              />
            </div>
            <div>
              <Label htmlFor="machine-host">IP Address / Host</Label>
              <Input
                id="machine-host"
                placeholder="192.168.1.10"
                value={form.host}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, host: e.target.value }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="machine-user">SSH User</Label>
                <Input
                  id="machine-user"
                  placeholder="root"
                  value={form.ssh_user}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      ssh_user: e.target.value,
                    }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="machine-port">SSH Port</Label>
                <Input
                  id="machine-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.ssh_port}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      ssh_port: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label>Authentication</Label>
              <div className="mt-1 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={
                    form.auth_method === "password"
                      ? "default"
                      : "outline"
                  }
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      auth_method: "password",
                    }))
                  }
                >
                  Password
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={
                    form.auth_method === "private_key"
                      ? "default"
                      : "outline"
                  }
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      auth_method: "private_key",
                    }))
                  }
                >
                  Private Key
                </Button>
              </div>
            </div>
            {form.auth_method === "password" ? (
              <div>
                <Label htmlFor="machine-password">Password</Label>
                <Input
                  id="machine-password"
                  type="password"
                  placeholder="SSH password"
                  value={form.password}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      password: e.target.value,
                    }))
                  }
                />
              </div>
            ) : (
              <div>
                <Label htmlFor="machine-key">Private Key</Label>
                <textarea
                  id="machine-key"
                  rows={5}
                  placeholder="-----BEGIN RSA PRIVATE KEY-----"
                  value={form.private_key}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      private_key: e.target.value,
                    }))
                  }
                  className="w-full rounded-md border bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testInDialog?.busy}
                onClick={handleTestInDialog}
              >
                {testInDialog?.busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <PlugZap size={14} />
                )}
                Test Connection
              </Button>
              {testInDialog && (
                <span
                  className={`text-xs font-medium ${testInDialog.ok ? "text-emerald-600" : "text-rose-600"}`}
                >
                  {testInDialog.ok ? (
                    <CheckCircle2 size={14} className="mr-1 inline" />
                  ) : (
                    <AlertCircle size={14} className="mr-1 inline" />
                  )}
                  {testInDialog.message}
                </span>
              )}
            </div>

            {addError && (
              <p className="text-xs font-medium text-rose-600">{addError}</p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAddOpen(false)}
              disabled={adding}
            >
              Cancel
            </Button>
            <Button onClick={handleAddMachine} disabled={adding}>
              {adding && <Loader2 size={16} className="animate-spin" />}
              Add Machine
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MachinesPage;