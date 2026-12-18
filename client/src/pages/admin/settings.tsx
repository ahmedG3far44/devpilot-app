import { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/api";
import type { AdminSettings } from "@/types";
import { PageHeader } from "@/components/admin/widgets";

const toggles: Array<{
  key: keyof Pick<
    AdminSettings,
    | "emailNotifications"
    | "deploymentAlerts"
    | "securityAlerts"
    | "maintenanceMode"
    | "allowSignups"
    | "requireEmailVerification"
  >;
  label: string;
  description: string;
}> = [
  {
    key: "emailNotifications",
    label: "Email notifications",
    description: "Send the admin account platform notification emails.",
  },
  {
    key: "deploymentAlerts",
    label: "Deployment alerts",
    description: "Notify when deployments fail across the platform.",
  },
  {
    key: "securityAlerts",
    label: "Security alerts",
    description: "Notify on suspicious logins and credential changes.",
  },
  {
    key: "maintenanceMode",
    label: "Maintenance mode",
    description: "Temporarily block new deployments while maintaining servers.",
  },
  {
    key: "allowSignups",
    label: "Allow new signups",
    description: "Let new GitHub accounts register on the platform.",
  },
  {
    key: "requireEmailVerification",
    label: "Require email verification",
    description: "Ask users to verify their email before deploying.",
  },
];

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const result = await api<{ data: AdminSettings }>("/admin/settings");
        setSettings(result.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load settings");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await api<{ data: AdminSettings }>("/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          emailNotifications: settings.emailNotifications,
          deploymentAlerts: settings.deploymentAlerts,
          securityAlerts: settings.securityAlerts,
          maintenanceMode: settings.maintenanceMode,
          allowSignups: settings.allowSignups,
          requireEmailVerification: settings.requireEmailVerification,
          platformName: settings.platformName,
          platformUrl: settings.platformUrl,
        }),
      });
      setSettings(result.data);
      setNotice("Settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
        {error ?? "Unable to load settings"}
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Settings"
        description="Preferences for your admin account and the platform."
      />

      {error && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-600 dark:text-green-400">
          {notice}
        </div>
      )}

      <div className="space-y-4 rounded-xl border border-border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Platform name</Label>
            <Input
              value={settings.platformName}
              onChange={(event) =>
                setSettings({ ...settings, platformName: event.target.value })
              }
            />
          </div>
          <div className="space-y-1">
            <Label>Platform URL</Label>
            <Input
              value={settings.platformUrl}
              onChange={(event) =>
                setSettings({ ...settings, platformUrl: event.target.value })
              }
            />
          </div>
        </div>

        <div className="divide-y divide-border">
          {toggles.map((toggle) => (
            <label
              key={toggle.key}
              className="flex cursor-pointer items-start justify-between gap-4 py-3"
            >
              <span>
                <span className="block text-sm font-medium">{toggle.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {toggle.description}
                </span>
              </span>
              <Switch
                checked={Boolean(settings[toggle.key])}
                onCheckedChange={(checked) =>
                  setSettings({ ...settings, [toggle.key]: checked })
                }
              />
            </label>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <Button onClick={save} disabled={saving}>
          {saving ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Save settings
        </Button>
      </div>
    </div>
  );
}
