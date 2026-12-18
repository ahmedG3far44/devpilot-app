import { useCallback, useEffect, useState } from "react";
import { Check, Layers, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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
import { api } from "@/lib/api";
import type { Plan } from "@/types";
import { PageHeader } from "@/components/admin/widgets";
import { formatNumber } from "@/lib/format";

interface PlanFormState {
  name: string;
  slug: string;
  description: string;
  price: string;
  currency: string;
  interval: "month" | "year";
  projects: string;
  deploymentsPerMonth: string;
  machines: string;
  customDomains: string;
  features: string;
  isActive: boolean;
  isDefault: boolean;
}

const emptyForm: PlanFormState = {
  name: "",
  slug: "",
  description: "",
  price: "0",
  currency: "USD",
  interval: "month",
  projects: "1",
  deploymentsPerMonth: "10",
  machines: "0",
  customDomains: "0",
  features: "",
  isActive: true,
  isDefault: false,
};

function toForm(plan: Plan): PlanFormState {
  return {
    name: plan.name,
    slug: plan.slug,
    description: plan.description ?? "",
    price: String(plan.price),
    currency: plan.currency || "USD",
    interval: plan.interval,
    projects: String(plan.limits.projects),
    deploymentsPerMonth: String(plan.limits.deploymentsPerMonth),
    machines: String(plan.limits.machines),
    customDomains: String(plan.limits.customDomains),
    features: plan.features.join("\n"),
    isActive: plan.isActive,
    isDefault: plan.isDefault,
  };
}

export default function AdminPlans() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  const [form, setForm] = useState<PlanFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<{ data: Plan[] }>("/admin/plans");
      setPlans(result.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load plans");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openNew = () => {
    setForm(emptyForm);
    setEditing("new");
  };

  const openEdit = (plan: Plan) => {
    setForm(toForm(plan));
    setEditing(plan);
  };

  const update = <K extends keyof PlanFormState>(
    key: K,
    value: PlanFormState[K],
  ) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name,
      slug: form.slug.toLowerCase().replace(/\s+/g, "-"),
      description: form.description,
      price: Number(form.price) || 0,
      currency: form.currency || "USD",
      interval: form.interval,
      limits: {
        projects: Number(form.projects) || 0,
        deploymentsPerMonth: Number(form.deploymentsPerMonth) || 0,
        machines: Number(form.machines) || 0,
        customDomains: Number(form.customDomains) || 0,
      },
      features: form.features
        .split("\n")
        .map((feature) => feature.trim())
        .filter(Boolean),
      isActive: form.isActive,
      isDefault: form.isDefault,
    };

    try {
      if (editing === "new") {
        await api("/admin/plans", {
          method: "POST",
          body: JSON.stringify(payload),
        });
      } else if (editing) {
        await api(`/admin/plans/${editing._id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      }
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (plan: Plan) => {
    if (!window.confirm(`Delete plan "${plan.name}"?`)) return;
    setDeletingId(plan._id);
    try {
      await api(`/admin/plans/${plan._id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Subscription plans"
        description="Create and adjust the plans available to users."
        actions={
          <Button size="sm" onClick={openNew}>
            <Plus className="mr-2 h-4 w-4" />
            New plan
          </Button>
        }
      />

      {error && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : plans.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          No plans yet. Create the first one.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {plans.map((plan) => (
            <div
              key={plan._id}
              className="flex flex-col rounded-xl border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-1.5 font-semibold">
                    <Layers className="h-4 w-4" />
                    {plan.name}
                  </p>
                  <p className="mt-1 text-2xl font-bold">
                    {plan.price === 0 ? "Free" : `$${plan.price}`}
                    {plan.price !== 0 && (
                      <span className="text-xs font-normal text-muted-foreground">
                        /{plan.interval}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {plan.isDefault && <Badge>Default</Badge>}
                  {!plan.isActive && <Badge variant="outline">Inactive</Badge>}
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {plan.description || plan.slug}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {formatNumber(plan.subscriberCount ?? 0)} subscribers
              </p>

              <ul className="mt-3 flex-1 space-y-1 text-xs">
                <li className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Projects</span>
                  <span className="font-medium">{plan.limits.projects}</span>
                </li>
                <li className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Deploys / month</span>
                  <span className="font-medium">
                    {plan.limits.deploymentsPerMonth}
                  </span>
                </li>
                <li className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Machines</span>
                  <span className="font-medium">{plan.limits.machines}</span>
                </li>
                <li className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Custom domains</span>
                  <span className="font-medium">
                    {plan.limits.customDomains}
                  </span>
                </li>
                {plan.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-1.5 pt-1">
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-green-500" />
                    {feature}
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1"
                  onClick={() => openEdit(plan)}
                >
                  <Pencil className="mr-1.5 h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-destructive"
                  disabled={deletingId === plan._id}
                  onClick={() => remove(plan)}
                >
                  {deletingId === plan._id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing === "new" ? "New plan" : "Edit plan"}
            </DialogTitle>
            <DialogDescription>
              Limits use 0 for unlimited where applicable.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Name</Label>
                <Input
                  value={form.name}
                  onChange={(event) => update("name", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Slug</Label>
                <Input
                  value={form.slug}
                  onChange={(event) => update("slug", event.target.value)}
                  placeholder="pro"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Description</Label>
              <Input
                value={form.description}
                onChange={(event) => update("description", event.target.value)}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Price</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.price}
                  onChange={(event) => update("price", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Currency</Label>
                <Input
                  value={form.currency}
                  onChange={(event) => update("currency", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Interval</Label>
                <Select
                  value={form.interval}
                  onValueChange={(value) =>
                    update("interval", value as "month" | "year")
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="month">Monthly</SelectItem>
                    <SelectItem value="year">Yearly</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="space-y-1">
                <Label>Projects</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.projects}
                  onChange={(event) => update("projects", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Deploys</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.deploymentsPerMonth}
                  onChange={(event) =>
                    update("deploymentsPerMonth", event.target.value)
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Machines</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.machines}
                  onChange={(event) => update("machines", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Domains</Label>
                <Input
                  type="number"
                  min="0"
                  value={form.customDomains}
                  onChange={(event) =>
                    update("customDomains", event.target.value)
                  }
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Features (one per line)</Label>
              <textarea
                value={form.features}
                onChange={(event) => update("features", event.target.value)}
                className="min-h-[90px] w-full rounded-md border border-input bg-transparent p-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.isActive}
                  onCheckedChange={(checked) => update("isActive", checked)}
                />
                Active
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch
                  checked={form.isDefault}
                  onCheckedChange={(checked) => update("isDefault", checked)}
                />
                Default plan
              </label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              onClick={save}
              disabled={saving || !form.name || !form.slug}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editing === "new" ? "Create plan" : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
