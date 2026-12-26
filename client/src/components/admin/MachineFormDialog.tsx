import { useRef, useState, type FormEvent } from "react";
import { KeyRound, Loader2, LockKeyhole, Plus, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/lib/api";
import type { AdminDefaultMachine, MachineAuthType } from "@/types";

const DEFAULT_SCRIPTS_PATH = "/opt/devpilot/scripts";

export function MachineFormDialog({
  defaultMachine,
  onSaved,
  disabled,
}: {
  defaultMachine?: AdminDefaultMachine;
  onSaved: () => void;
  disabled?: boolean;
}) {
  const editingDefault = defaultMachine !== undefined;
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
      <DialogTrigger asChild>
        <Button size="sm" variant={editingDefault ? "outline" : "default"} disabled={disabled}>
          {editingDefault ? <Server /> : <Plus />}
          {editingDefault ? "Configure default" : "Add machine"}
        </Button>
      </DialogTrigger>
      {open && (
        <MachineForm
          defaultMachine={defaultMachine}
          saving={saving}
          setSaving={setSaving}
          onCancel={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            onSaved();
          }}
        />
      )}
    </Dialog>
  );
}

function MachineForm({
  defaultMachine,
  saving,
  setSaving,
  onCancel,
  onSaved,
}: {
  defaultMachine?: AdminDefaultMachine;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const editingDefault = defaultMachine !== undefined;
  const [authType, setAuthType] = useState<MachineAuthType>(defaultMachine?.authType ?? "privateKey");
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const hasStoredCredential = authType === defaultMachine?.authType &&
    Boolean(authType === "password" ? defaultMachine.hasPassword : defaultMachine.hasPrivateKey);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const host = String(data.get("host") ?? "").trim();
    const username = String(data.get("username") ?? "").trim();
    const port = Number(data.get("port"));
    const credential = String(data.get("credential") ?? "");
    const secret = authType === "privateKey" ? credential.trim() : credential;

    if (!name || !host || !username || (!secret && !hasStoredCredential)) {
      setError("Enter the machine name, host, SSH username, and credential.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await api(editingDefault ? "/admin/default-machine" : "/admin/machines", {
        method: editingDefault ? "PUT" : "POST",
        body: JSON.stringify({
          name,
          host,
          username,
          port,
          authType,
          ...(secret && { [authType]: secret }),
          scriptsPath: String(data.get("scriptsPath") ?? "").trim() || undefined,
        }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the machine");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent
      className="grid max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-xl"
      showCloseButton={!saving}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        title.current?.focus();
      }}
    >
      <DialogHeader className="flex-row items-start gap-3 border-b px-5 py-4 pr-12 text-left sm:px-6 sm:pr-12">
        <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <Server className="size-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <DialogTitle ref={title} tabIndex={-1} className="outline-none">
            {editingDefault ? "Configure default machine" : "Add machine"}
          </DialogTitle>
          <DialogDescription>
            {editingDefault
              ? "Set the server used when a project has no machine assigned."
              : "Add a VPS or dedicated server to the dashboard using SSH."}
          </DialogDescription>
        </div>
      </DialogHeader>

      <form className="flex min-h-0 flex-col" onSubmit={submit}>
        <fieldset disabled={saving} className="min-h-0 min-w-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          <section aria-labelledby="machine-connection" className="space-y-3">
            <h3 id="machine-connection" className="text-sm font-semibold">Connection</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="admin-machine-name">Machine name</Label>
                <Input id="admin-machine-name" name="name" required
                  defaultValue={defaultMachine?.name ?? (editingDefault ? "Default deployment server" : "")}
                  placeholder="Production VPS" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-machine-host">Hostname or IP</Label>
                <Input id="admin-machine-host" name="host" required autoCapitalize="none" spellCheck={false}
                  defaultValue={defaultMachine?.host} placeholder="203.0.113.10" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-machine-user">SSH username</Label>
                <Input id="admin-machine-user" name="username" required autoCapitalize="none" spellCheck={false}
                  defaultValue={defaultMachine?.username} placeholder="ubuntu" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-machine-port">SSH port</Label>
                <Input id="admin-machine-port" name="port" type="number" inputMode="numeric" min={1} max={65535}
                  required defaultValue={defaultMachine?.port ?? 22} />
              </div>
            </div>
          </section>

          <fieldset className="min-w-0 space-y-3 border-t pt-4">
            <legend className="pr-3 text-sm font-semibold">SSH authentication</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ["privateKey", "Private key", KeyRound],
                ["password", "Password", LockKeyhole],
              ] as const).map(([value, label, Icon]) => (
                <label key={value} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium has-checked:border-primary/60 has-checked:bg-primary/10 has-focus-visible:ring-2 has-focus-visible:ring-ring">
                  <input type="radio" name="authType" value={value} className="sr-only"
                    checked={authType === value} onChange={() => setAuthType(value)} />
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {label}
                </label>
              ))}
            </div>
            <div className="space-y-1.5" key={authType}>
              <Label htmlFor="admin-machine-secret">
                {authType === "password" ? "SSH password" : "SSH private key"}
              </Label>
              {authType === "password" ? (
                <Input id="admin-machine-secret" name="credential" type="password" autoComplete="new-password"
                  required={!hasStoredCredential} placeholder="Enter SSH password" />
              ) : (
                <textarea id="admin-machine-secret" name="credential" rows={3}
                  className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  autoComplete="off" spellCheck={false} required={!hasStoredCredential}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" />
              )}
              {hasStoredCredential && (
                <p className="text-xs text-muted-foreground">Leave blank to keep the stored credential.</p>
              )}
            </div>
          </fieldset>

          <details className="rounded-lg border bg-muted/20 px-3 py-2.5">
            <summary className="cursor-pointer text-sm font-medium">Advanced settings</summary>
            <div className="mt-3 space-y-1.5">
              <Label htmlFor="admin-machine-scripts">Deployment scripts path</Label>
              <Input id="admin-machine-scripts" name="scriptsPath"
                defaultValue={defaultMachine?.scripts_path ?? DEFAULT_SCRIPTS_PATH} spellCheck={false} />
            </div>
          </details>
        </fieldset>

        <DialogFooter className="shrink-0 border-t bg-background px-5 py-3 sm:px-6">
          <div className="flex w-full flex-col gap-3">
            {error && <p role="alert" className="break-words rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="motion-safe:animate-spin" />}
                {saving ? "Saving…" : editingDefault ? "Save default machine" : "Add machine"}
              </Button>
            </div>
          </div>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
