import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import Seo from "@/components/Seo";
import { DeploymentDetailsSkeleton } from "@/components/PageSkeletons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageLoadingIndicator } from "@/components/ui/skeleton";
import {
  GitBranch,
  Clock,
  Zap,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  Trash2,
  Settings,
  Plus,
  Edit2,
  Save,
  X,
  Terminal,
  ChevronDown,
  ChevronUp,
  CalendarSyncIcon,
  ExternalLink,
  Webhook,
  Server,
  Cpu,
  Copy,
  Check,
  Eye,
  EyeOff,
  Activity,
  History,
  Timer,
  Rocket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, formatDuration, formatTimestamp } from "@/lib/utils";
import { githubRepositoryPath } from "@/lib/github";
import { formatProjectPort } from "@/lib/format";
import { useProject } from "@/context/projects/ProjectsContext";
import { useNavigate, useParams } from "react-router-dom";
import DeploymentLogs from "@/components/DeploymentLogs";
import { WebhookDeploymentTerminal } from "@/components/WebhookDeploymentTerminal";
import { ThemeImage } from "@/components/DeploymentProjectForm";
import type {
  Deployment,
  DeploymentResult,
  DeploymentStatus,
  EnvVariable,
  Machine,
  ProjectDetailsData,
  ProjectStatus,
} from "@/types";
import { useDeploymentLogs } from "@/hooks/useDeploymentLogs";
import {
  triggerLabel,
  useProjectEvents,
  type ActiveDeploymentInfo,
  type ProjectActivityRecord,
} from "@/hooks/useProjectEvents";
import { api } from "@/lib/api";

const BASE_URL = import.meta.env.VITE_BASE_URL as string;

export default function DeploymentDetails() {
  const { projectId } = useParams();
  return <DeploymentDetailsPage key={projectId} projectId={projectId!} />;
}

function DeploymentDetailsPage({ projectId }: { projectId: string }) {
  const { deleteProject, getProjectDetailsById, deleting } = useProject();
  const [projectData, setProjectData] = useState<ProjectDetailsData | null>(
    null,
  );
  const [loadFailed, setLoadFailed] = useState(false);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [webhook, setWebhook] = useState<{
    url: string;
    secret: string;
    auto_deploy: boolean;
    branch: string;
    verified?: boolean;
    verified_at?: string | null;
  } | null>(null);
  const [machine, setMachine] = useState<Machine | null>(null);
  const navigate = useNavigate();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [showEnvDialog, setShowEnvDialog] = useState(false);
  const [showRuntimeLogs, setShowRuntimeLogs] = useState(false);
  const [, setMustRedeploy] = useState(false);
  const [envVariables, setEnvVariables] = useState<EnvVariable[]>([]);
  const [editedConfig, setEditedConfig] = useState<
    Partial<ProjectDetailsData> | null
  >(null);
  const [redeployLogs, setRedeployLogs] = useState<string[]>([]);
  const [redeployResult, setRedeployResult] = useState<DeploymentResult | null>(
    null,
  );
  const [isRedeploying, setIsRedeploying] = useState(false);

  const [newEnvKey, setNewEnvKey] = useState("");
  const projectRequest = useRef(0);

  async function fetchProjectDetails() {
    const request = ++projectRequest.current;
    try {
      const data = await getProjectDetailsById(projectId);
      if (request !== projectRequest.current) return;
      if (data?.project) {
        setProjectData(data.project);
        setDeployments(data.deployments || []);
        setWebhook(data.webhook ?? null);
        setMachine(data.machine ?? null);
        setLoadFailed(false);
      } else {
        setLoadFailed(true);
      }
    } catch (error) {
      if (request !== projectRequest.current) return;
      setLoadFailed(true);
      console.error("Failed to fetch project details:", error);
    }
  }

  const {
    connected: eventsConnected,
    activeDeployment,
    liveLogs,
    liveResult,
    recentEvents,
    bannerEvent,
    dismissBanner,
    clearLiveLogs,
  } = useProjectEvents(projectId, fetchProjectDetails);

  const isWebhookConfigured =
    Boolean(webhook?.url && webhook?.secret) &&
    (Boolean(webhook?.verified) ||
      recentEvents.some((ev) => ev.type === "webhook_received"));
  const canShowWebhookEventsCard =
    Boolean(webhook?.auto_deploy) && isWebhookConfigured;

  const isAnyRedeploying =
    isRedeploying || Boolean(activeDeployment) || Boolean(projectData?.deploying);
  const webhookDeployment = activeDeployment?.trigger === "webhook" ? activeDeployment : null;

  const showingLocalRedeploy =
    isRedeploying || redeployLogs.length > 0 || Boolean(redeployResult);
  const showingBackgroundRedeploy =
    !webhookDeployment && !showingLocalRedeploy &&
    (Boolean(activeDeployment) || liveLogs.length > 0 || Boolean(liveResult));

  const displayedLogs = showingLocalRedeploy ? redeployLogs : liveLogs;
  const displayedLogsDeploying = showingLocalRedeploy
    ? isRedeploying
    : Boolean(activeDeployment);
  const displayedLogsResult = showingLocalRedeploy
    ? redeployResult
    : liveResult;

  useEffect(() => {
    if (webhookDeployment && !isRedeploying) {
      setRedeployLogs([]);
      setRedeployResult(null);
    }
  }, [webhookDeployment, isRedeploying]);

  const confirmDelete = async () => {
    try {
      await deleteProject(projectId!);
      setShowDeleteDialog(false);
      navigate("/projects");
    } catch {
      setShowDeleteDialog(true);
    } finally {
      setDeleteConfirmName("");
      setShowDeleteDialog(false);
    }
  };

  const handleRedeploy = async (projectId: string) => {
    if (!projectData) return;
    setIsRedeploying(true);
    setRedeployLogs(["> Initializing redeploy..."]);
    setRedeployResult(null);

    try {
      const response = await fetch(
        `${BASE_URL}/deployment/${projectId}/redeploy`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            branch: projectData.branch || "main",
            main_dir: editedConfig?.main_dir ?? projectData.main_dir,
            build_script:
              editedConfig?.build_script ?? projectData.build_script,
            run_script: editedConfig?.run_script ?? projectData.run_script,
            package_manager:
              editedConfig?.package_manager ?? projectData.package_manager,
            typescript: editedConfig?.typescript ?? projectData.typescript,
            environments: envVariables,
          }),
        },
      );

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Server Error (${response.status}): ${errText}`);
      }

      if (!response.body) {
        throw new Error("ReadableStream not supported in this browser.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let fullText = "";

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          setRedeployLogs((prev) => [...prev, "> Connection closed."]);
          break;
        }

        const chunk = decoder.decode(value, { stream: true });
        fullText += chunk;
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        if (lines.length > 0) {
          setRedeployLogs((prev) => [...prev, ...lines]);
        }
      }

      if (fullText.includes("DEPLOY_STATUS:SUCCESS")) {
        setRedeployResult({ status: "success", projectId });
        setMustRedeploy(false);
        setEditedConfig(null);
      } else if (fullText.includes("DEPLOY_STATUS:FAILED")) {
        setRedeployResult({
          status: "error",
          message: "Redeploy failed. Check the logs above for details.",
        });
      } else {
        setRedeployResult({
          status: "error",
          message:
            "Redeploy ended without success confirmation. Check the logs above.",
        });
      }

      await fetchProjectDetails();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Redeploy request failed";
      setRedeployResult({ status: "error", message });
      setRedeployLogs((prev) => [...prev, `> Error: ${message}`]);
    } finally {
      setIsRedeploying(false);
    }
  };

  const canShowLogs = () => {
    return (
      projectData && ["next", "nest", "express"].includes(projectData.type)
    );
  };

  const calculateUptime = (createdAt: string | Date) => {
    const start = new Date(createdAt).getTime();
    const now = Date.now();

    if (isNaN(start)) {
      throw new Error("Invalid project creation datetime");
    }

    const diffMs = now - start;

    const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    return { days, hours, minutes };
  };

  const calculateDeploymentDuration = () => {
    if (deployments.length === 0) return 0;
    const latest = deployments[0];
    const created = new Date(latest.createdAt);
    const updated = new Date(latest.updatedAt);
    return Math.floor((updated.getTime() - created.getTime()) / 1000); // seconds
  };

  useEffect(() => {
    fetchProjectDetails();
  }, [projectId]);

  if (!projectData) {
    return loadFailed ? (
      <Alert variant="destructive" className="mx-auto my-8 max-w-xl">
        <AlertCircle />
        <AlertTitle>Could not load deployment details</AlertTitle>
        <AlertDescription>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setLoadFailed(false);
              void fetchProjectDetails();
            }}
          >
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    ) : (
      <DeploymentDetailsSkeleton />
    );
  }

  const { days, hours, minutes } = calculateUptime(projectData?.createdAt);

  const uptimeString = `${days > 0 ? `${days}d ` : ""}${hours > 0 ? `${hours}h ` : ""}${minutes > 0 ? `${minutes}m` : ""}`;
  const displayUptime = uptimeString || "N/A";

  if (deleting) {
    return <PageLoadingIndicator label="Deleting project…" />;
  }
  return (
    <div className="min-h-screen bg-background text-foreground">
      <DeploymentsAction
        envVariables={envVariables}
        projectData={projectData}
        setShowDeleteDialog={setShowDeleteDialog}
        setDeleteConfirmName={setDeleteConfirmName}
        setShowEnvDialog={setShowEnvDialog}
        isRedeploying={isAnyRedeploying}
        onRedeploy={handleRedeploy}
        fetchProjectDetails={fetchProjectDetails}
        canShowLogs={Boolean(canShowLogs())}
        showRuntimeLogs={showRuntimeLogs}
        onToggleLogs={() => setShowRuntimeLogs((prev) => !prev)}
      />

      <LiveActivityBanner
        activeDeployment={webhookDeployment ? null : activeDeployment}
        bannerEvent={webhookDeployment ? null : bannerEvent}
        onDismiss={dismissBanner}
      />

      {webhookDeployment && (
        <WebhookDeploymentTerminal
          key={webhookDeployment.deploymentId}
          deployment={webhookDeployment}
          logs={liveLogs}
          connected={eventsConnected}
        />
      )}

      {!webhookDeployment && (showingLocalRedeploy || showingBackgroundRedeploy) && (
        <div className="container mx-auto pt-6">
          <DeploymentLogs
            logs={displayedLogs}
            isDeploying={displayedLogsDeploying}
            projectName={projectData?.name}
            result={displayedLogsResult}
            onReset={
              showingBackgroundRedeploy && !activeDeployment
                ? clearLiveLogs
                : undefined
            }
          />
        </div>
      )}

      <main className="container mx-auto py-8">
        <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
          <div className="lg:col-span-2 space-y-4 lg:sticky lg:top-20 lg:self-start">
            <DeploymentsInsights
              projectData={projectData}
              uptime={displayUptime}
              deploymentDuration={calculateDeploymentDuration()}
              totalDeployments={deployments.length}
            />

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm font-medium">
                  <Clock className="h-4 w-4" />
                  Deployment History
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DeploymentHistory
                  deployments={deployments}
                  getStatusColor={getStatusColor}
                />
              </CardContent>
            </Card>

            {canShowWebhookEventsCard && (
              <WebhookEventsCard
                eventsConnected={eventsConnected}
                recentEvents={recentEvents}
              />
            )}

            {canShowLogs() && showRuntimeLogs && (
              <RuntimeLogs
                projectId={projectId!}
                onHide={() => setShowRuntimeLogs(false)}
              />
            )}
          </div>

          <div className="space-y-6">
            <ProjectConfiguration
              projectData={projectData}
              onConfigEdit={(config) => {
                setEditedConfig(config);
                setMustRedeploy(true);
              }}
            />
            <DeploymentAutomation
              projectId={projectData._id}
              repositoryUrl={projectData.clone_url}
              initial={webhook}
              onSaved={fetchProjectDetails}
            />
            <MachineCard machine={machine} />
            <EnvironmentVariables
              envVariables={envVariables}
              setEnvVariables={setEnvVariables}
              setMustRedeploy={setMustRedeploy}
              projectData={projectData}
              showEnvDialog={showEnvDialog}
              newEnvKey={newEnvKey}
              setNewEnvKey={setNewEnvKey}
              setShowEnvDialog={setShowEnvDialog}
            />
          </div>
        </div>
      </main>

      <Dialog
        open={showDeleteDialog}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteConfirmName("");
            setShowDeleteDialog(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Project</DialogTitle>
            <DialogDescription className="pt-2">
              This action cannot be undone. All data, deployments, and
              configurations will be permanently removed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="confirm-name">
                Type{" "}
                <span className="font-semibold">"{projectData?.name}"</span> to
                confirm deletion:
              </Label>
              <Input
                id="confirm-name"
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={projectData?.name}
                className="border-red-300 focus-visible:rose-red-700"
              />
            </div>
          </div>
          <DialogFooter className="space-x-1">
            <Button
              variant="outline"
              onClick={() => {
                setDeleteConfirmName("");
                setShowDeleteDialog(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={deleteConfirmName !== projectData?.name}
              onClick={confirmDelete}
            >
              Delete Project
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DeploymentsInsights({
  projectData,
  uptime,
  deploymentDuration,
  totalDeployments,
}: {
  projectData: ProjectDetailsData;
  uptime: string;
  deploymentDuration: number;
  totalDeployments: number;
}) {
  const stats = [
    {
      label: "Uptime",
      value: uptime,
      hint: "Since initial deploy",
      icon: Activity,
      iconClass:
        "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      valueClass: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Last Updated",
      value: formatTimestamp(new Date(projectData.updatedAt)),
      hint: new Date(projectData.updatedAt).toLocaleDateString(),
      icon: History,
      iconClass:
        "border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-400",
      valueClass: "text-foreground",
    },
    {
      label: "Deploy Time",
      value: formatDuration(deploymentDuration),
      hint: "Latest build duration",
      icon: Timer,
      iconClass:
        "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      valueClass: "text-foreground",
    },
    {
      label: "Total Deploys",
      value: String(totalDeployments),
      hint: projectData.version ? `Current ${projectData.version}` : "All releases",
      icon: Rocket,
      iconClass:
        "border-violet-500/25 bg-violet-500/10 text-violet-600 dark:text-violet-400",
      valueClass: "text-foreground",
    },
  ];

  return (
    <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
      {stats.map((item) => {
        const Icon = item.icon;
        return (
          <Card
            key={item.label}
            className="gap-3 py-4 transition-colors hover:border-foreground/15"
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0 px-4 pb-0">
              <CardTitle className="text-xs font-medium text-muted-foreground">
                {item.label}
              </CardTitle>
              <span
                className={cn(
                  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                  item.iconClass,
                )}
              >
                <Icon className="h-3.5 w-3.5" />
              </span>
            </CardHeader>
            <CardContent className="px-4 pt-0">
              <div
                className={cn(
                  "truncate text-xl font-semibold tracking-tight tabular-nums",
                  item.valueClass,
                )}
                title={item.value}
              >
                {item.value}
              </div>
              <p className="mt-1 truncate text-[11px] text-muted-foreground">
                {item.hint}
              </p>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

const getStatusColor = (status: ProjectStatus | DeploymentStatus) => {
  switch (status) {
    case "active":
    case "success":
      return "bg-green-500/10 text-green-500 border-green-500/20";
    case "failed":
      return "bg-red-500/10 text-red-500 border-red-500/20";
    case "stopped":
      return "bg-gray-500/10 text-gray-500 border-gray-500/20";
    case "pending":
      return "bg-amber-500/10 text-amber-500 border-amber-500/20";
    default:
      return "";
  }
};

const PROJECT_TYPE_IMAGES: Record<string, string> = {
  react: "/images/reactjs.png",
  nest: "/images/nestjs.png",
  express: "/images/expressjs.png",
  static: "/images/static.png",
};

const PACKAGE_MANAGER_IMAGES: Record<string, string> = {
  npm: "/images/npm.svg",
  pnpm: "/images/pnpm.svg",
  yarn: "/images/yarn.svg",
  bun: "/images/bun.svg",
};

const STATUS_BADGE_STYLES: Record<string, string> = {
  active:
    "bg-green-500/10 text-green-500 border-green-500/30 hover:bg-green-500/10",
  success:
    "bg-green-500/10 text-green-500 border-green-500/30 hover:bg-green-500/10",
  failed: "bg-red-500/10 text-red-500 border-red-500/30 hover:bg-red-500/10",
  stopped: "bg-gray-500/10 text-gray-500 border-gray-500/30 hover:bg-gray-500/10",
  pending:
    "bg-amber-500/10 text-amber-500 border-amber-500/30 hover:bg-amber-500/10",
};

const STATUS_DOT_STYLES: Record<string, string> = {
  active: "bg-green-500",
  success: "bg-green-500",
  failed: "bg-red-500",
  stopped: "bg-gray-400",
  pending: "bg-amber-500",
};

function StatusBadge({ status }: { status: string }) {
  const isActive = status === "active";
  return (
    <Badge
      className={cn(
        "gap-1.5 border px-2.5 py-1 capitalize",
        STATUS_BADGE_STYLES[status] ??
          "bg-muted text-muted-foreground border-border",
      )}
    >
      <span
        className={cn(
          "h-2 w-2 rounded-full",
          STATUS_DOT_STYLES[status] ?? "bg-gray-400",
          isActive && "animate-pulse",
        )}
      />
      {status}
    </Badge>
  );
}

function ProjectTypeBadge({ type }: { type: string }) {
  return (
    <Badge
      variant="outline"
      className="gap-1.5 border-border bg-card px-2.5 py-1 font-medium"
    >
      {type === "next" ? (
        <ThemeImage size={16} />
      ) : (
        <img
          src={PROJECT_TYPE_IMAGES[type]}
          alt=""
          width={16}
          height={16}
          className="object-contain"
        />
      )}
      <span className="capitalize">{type}</span>
    </Badge>
  );
}

function ProjectConfiguration({
  projectData,
  onConfigEdit,
}: {
  projectData: ProjectDetailsData;
  onConfigEdit: (config: Partial<ProjectDetailsData>) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<ProjectDetailsData>>({});

  const startEdit = () => {
    setDraft({
      main_dir: projectData.main_dir,
      build_script: projectData.build_script,
      run_script: projectData.run_script,
      package_manager: projectData.package_manager,
      typescript: projectData.typescript,
    });
    setEditing(true);
  };

  const saveEdit = () => {
    onConfigEdit(draft);
    setEditing(false);
  };

  const updateField = (field: keyof ProjectDetailsData, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
  };

  const isStatic = projectData.type === "static";

  const repoUrl = projectData.clone_url.replace(/\.git$/, "");

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" />
            Project Configuration
          </CardTitle>
          {!editing && (
            <Button onClick={startEdit} size="sm" variant="outline">
              <Edit2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs text-muted-foreground">Clone URL</Label>
            <a
              href={repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Open repository in new tab"
              title="Open repository in new tab"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ExternalLink size={14} />
            </a>
          </div>
          <p className="text-sm break-all text-muted-foreground">{projectData.clone_url}</p>
        </div>
        <Separator />
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Branch</Label>
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-muted/40 px-2.5 py-1 font-mono text-xs font-medium text-foreground">
              <GitBranch className="h-3.5 w-3.5 text-muted-foreground" />
              {projectData.branch || "main"}
            </span>
          </div>
        </div>
        <Separator />
        <div className="space-y-1">
          <Label htmlFor="project-port" className="text-xs text-muted-foreground">
            Port Number
          </Label>
          <Input
            id="project-port"
            className="font-mono"
            value={formatProjectPort(projectData.type, projectData.port)}
            readOnly
          />
        </div>
        <Separator />
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">
            Main Directory
          </Label>
          {editing ? (
            <Input
              value={draft.main_dir ?? ""}
              onChange={(e) => updateField("main_dir", e.target.value)}
            />
          ) : (
            <p className="text-sm font-mono">{projectData.main_dir}</p>
          )}
        </div>
        <Separator />
        {!isStatic && (
          <>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Build Script
              </Label>
              {editing ? (
                <Input
                  value={draft.build_script ?? ""}
                  onChange={(e) => updateField("build_script", e.target.value)}
                />
              ) : (
                <p className="text-sm font-mono">{projectData.build_script}</p>
              )}
            </div>
            <Separator />
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">
                Run Script
              </Label>
              {editing ? (
                <Input
                  value={draft.run_script ?? ""}
                  onChange={(e) => updateField("run_script", e.target.value)}
                />
              ) : (
                <p className="text-sm font-mono">
                  {projectData.run_script || "N/A"}
                </p>
              )}
            </div>
            <Separator />
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Package Manager
              </Label>
              {editing ? (
                <Select
                  value={draft.package_manager ?? "npm"}
                  onValueChange={(value) =>
                    updateField("package_manager", value)
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["npm", "pnpm", "yarn", "bun", "n/a"].map((pkg) => (
                      <SelectItem key={pkg} value={pkg}>
                        <span className="flex items-center gap-2">
                          {PACKAGE_MANAGER_IMAGES[pkg] && (
                            <img
                              src={PACKAGE_MANAGER_IMAGES[pkg]}
                              alt=""
                              width={15}
                              height={15}
                              className="object-contain"
                            />
                          )}
                          <span>{pkg}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div>
                  <Badge
                    variant="outline"
                    className="gap-1.5 border-border bg-card px-2.5 py-1 font-medium text-foreground"
                  >
                    {PACKAGE_MANAGER_IMAGES[projectData.package_manager] && (
                      <img
                        src={PACKAGE_MANAGER_IMAGES[projectData.package_manager]}
                        alt={projectData.package_manager}
                        width={16}
                        height={16}
                        className="object-contain"
                      />
                    )}
                    <span className="capitalize">
                      {projectData.package_manager || "n/a"}
                    </span>
                  </Badge>
                </div>
              )}
            </div>
            <Separator />
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                TypeScript
              </Label>
              {editing ? (
                <Switch
                  checked={draft.typescript ?? false}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => ({ ...prev, typescript: checked }))
                  }
                />
              ) : (
                <div>
                  {projectData.typescript ? (
                    <Badge
                      variant="outline"
                      className="gap-1.5 border-blue-500/30 bg-blue-500/10 px-2.5 py-1 font-medium text-blue-600 dark:text-blue-400"
                    >
                      <img
                        src="/images/typescript.png"
                        alt="TypeScript"
                        width={15}
                        height={15}
                        className="object-contain"
                      />
                      <span>TypeScript</span>
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="gap-1.5 border-border bg-muted/40 px-2.5 py-1 font-medium text-muted-foreground"
                    >
                      <img
                        src="/images/typescript.png"
                        alt=""
                        width={15}
                        height={15}
                        className="object-contain opacity-40 grayscale"
                      />
                      <span>No</span>
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </>
        )}
        {editing && (
          <>
            {!isStatic && <Separator />}
            <div className="flex gap-2">
              <Button onClick={saveEdit} size="sm" className="gap-2">
                <Save className="h-4 w-4" />
                Save Changes
              </Button>
              <Button
                onClick={() => setEditing(false)}
                variant="outline"
                size="sm"
              >
                Cancel
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function LiveActivityBanner({
  activeDeployment,
  bannerEvent,
  onDismiss,
}: {
  activeDeployment: ActiveDeploymentInfo | null;
  bannerEvent: ProjectActivityRecord | null;
  onDismiss: () => void;
}) {
  if (activeDeployment) {
    const title =
      activeDeployment.trigger === "env-sync"
          ? `Environment sync redeploying (${activeDeployment.version})`
          : `Redeploying ${activeDeployment.version}`;

    return (
      <div className="container mx-auto pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3 min-w-0">
            <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-amber-500" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-foreground">{title}</p>
                <Badge
                  variant="outline"
                  className="gap-1.5 border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                  In progress
                </Badge>
                {activeDeployment.branch && (
                  <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    <GitBranch className="h-3 w-3" />
                    {activeDeployment.branch}
                  </span>
                )}
                {activeDeployment.commit?.sha && (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {activeDeployment.commit.sha.slice(0, 7)}
                  </code>
                )}
              </div>
              {activeDeployment.commit?.message && (
                <p className="truncate text-xs text-muted-foreground">
                  {activeDeployment.commit.message}
                  {activeDeployment.commit.author?.name
                    ? ` · ${activeDeployment.commit.author.name}`
                    : ""}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!bannerEvent) return null;

  if (bannerEvent.type === "webhook_received") {
    const tone =
      bannerEvent.action === "accepted"
        ? "border-green-500/30 bg-green-500/10"
        : bannerEvent.action === "ping"
          ? "border-blue-500/30 bg-blue-500/10"
          : "border-amber-500/30 bg-amber-500/10";

    const badgeTone =
      bannerEvent.action === "accepted"
        ? "border-green-500/30 bg-green-500/15 text-green-600 dark:text-green-400"
        : bannerEvent.action === "ping"
          ? "border-blue-500/30 bg-blue-500/15 text-blue-600 dark:text-blue-400"
          : "border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400";

    return (
      <div className="container mx-auto pt-6">
        <div
          className={cn(
            "flex items-start justify-between gap-3 rounded-lg border p-4",
            tone,
          )}
        >
          <div className="flex items-start gap-3 min-w-0">
            <Webhook className="mt-0.5 h-5 w-5 shrink-0 text-foreground" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">
                  Webhook event received ({bannerEvent.event})
                </p>
                <Badge variant="outline" className={cn("capitalize", badgeTone)}>
                  {bannerEvent.action}
                </Badge>
                {bannerEvent.commit?.sha && (
                  <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                    {bannerEvent.commit.sha.slice(0, 7)}
                  </code>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {bannerEvent.message} ·{" "}
                {formatTimestamp(new Date(bannerEvent.timestamp))}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            className="h-7 w-7 shrink-0 p-0"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  if (bannerEvent.type === "deploy_finished") {
    const ok = bannerEvent.status === "success";
    return (
      <div className="container mx-auto pt-6">
        <div
          className={cn(
            "flex items-start justify-between gap-3 rounded-lg border p-4",
            ok
              ? "border-green-500/30 bg-green-500/10"
              : "border-red-500/30 bg-red-500/10",
          )}
        >
          <div className="flex items-start gap-3 min-w-0">
            {ok ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green-500" />
            ) : (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">
                  {triggerLabel(bannerEvent.trigger)} {ok ? "succeeded" : "failed"}{" "}
                  ({bannerEvent.version})
                </p>
                <Badge
                  variant="outline"
                  className={cn(
                    "capitalize",
                    ok
                      ? "border-green-500/30 bg-green-500/15 text-green-600 dark:text-green-400"
                      : "border-red-500/30 bg-red-500/15 text-red-600 dark:text-red-400",
                  )}
                >
                  {bannerEvent.status}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Completed in {formatDuration(Math.floor(bannerEvent.duration_ms / 1000))}
                {bannerEvent.error ? ` · ${bannerEvent.error}` : ""}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            className="h-7 w-7 shrink-0 p-0"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  return null;
}

function WebhookEventsCard({
  eventsConnected,
  recentEvents,
}: {
  eventsConnected: boolean;
  recentEvents: ProjectActivityRecord[];
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Webhook className="h-4 w-4" />
            Webhook & Redeploy Events
          </CardTitle>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 text-xs font-normal",
              eventsConnected
                ? "text-green-600 dark:text-green-400"
                : "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                eventsConnected
                  ? "bg-green-500 animate-pulse"
                  : "bg-muted-foreground/50",
              )}
            />
            {eventsConnected ? "Live" : "Connecting"}
          </span>
        </div>
      </CardHeader>
      <CardContent>
        {recentEvents.length === 0 ? (
          <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
            No webhook or redeploy events received in this session yet.
          </p>
        ) : (
          <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
            {recentEvents.slice(0, 12).map((ev) => {
              const badgeText =
                ev.type === "webhook_received"
                  ? `${ev.event} · ${ev.action}`
                  : ev.type === "deploy_started"
                    ? "started"
                    : ev.status;
              const badgeClass =
                ev.type === "webhook_received"
                  ? ev.action === "accepted"
                    ? "border-green-500/30 bg-green-500/15 text-green-600 dark:text-green-400"
                    : ev.action === "ping"
                      ? "border-blue-500/30 bg-blue-500/15 text-blue-600 dark:text-blue-400"
                      : "border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                  : ev.type === "deploy_started"
                    ? "border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : ev.status === "success"
                      ? "border-green-500/30 bg-green-500/15 text-green-600 dark:text-green-400"
                      : "border-red-500/30 bg-red-500/15 text-red-600 dark:text-red-400";
              const summary =
                ev.type === "webhook_received"
                  ? ev.message
                  : `${triggerLabel(ev.trigger)} (${ev.version})`;

              return (
                <div
                  key={ev.id}
                  className="rounded-md border border-border/70 bg-muted/20 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className={cn(
                        "px-1.5 py-0 text-[11px] font-normal capitalize",
                        badgeClass,
                      )}
                    >
                      {badgeText}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      {formatTimestamp(new Date(ev.timestamp))}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {summary}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function DeploymentAutomation({
  projectId,
  repositoryUrl,
  initial,
  onSaved,
}: {
  projectId: string;
  repositoryUrl: string;
  initial: {
    url: string;
    secret: string;
    auto_deploy: boolean;
    branch: string;
  } | null;
  onSaved: () => Promise<void>;
}) {
  const repository = githubRepositoryPath(repositoryUrl);
  const addWebhookUrl = repository && `https://github.com/${repository}/settings/hooks/new`;
  const [enabled, setEnabled] = useState(initial?.auto_deploy ?? false);
  const [branch, setBranch] = useState(initial?.branch ?? "main");
  const [webhookUrl, setWebhookUrl] = useState(initial?.url ?? "");
  const [secret, setSecret] = useState(initial?.secret ?? "");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initial) return;
    setEnabled(initial.auto_deploy);
    setBranch(initial.branch);
    setWebhookUrl(initial.url);
    setSecret(initial.secret);
  }, [initial]);

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError("Clipboard is not available in this browser");
    }
  };

  const toggle = async (next: boolean) => {
    const previous = enabled;
    setEnabled(next);
    setSaving(true);
    setError(null);
    try {
      const data = await api<{
        auto_deploy: boolean;
        branch: string;
        webhook: { url: string; secret: string };
      }>(`/deployment/${projectId}/auto-deploy`, {
        method: "PATCH",
        body: JSON.stringify({ auto_deploy: next, branch }),
      });
      setEnabled(data.auto_deploy);
      setBranch(data.branch);
      setWebhookUrl(data.webhook.url);
      setSecret(data.webhook.secret);
      await onSaved();
    } catch (err) {
      setEnabled(previous);
      setError(err instanceof Error ? err.message : "Could not update auto deploy");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            <Webhook className="h-5 w-5" />
            Auto deploy
          </CardTitle>
          <Switch
            checked={enabled}
            onCheckedChange={toggle}
            disabled={saving}
            aria-label="Toggle auto deploy"
          />
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          When enabled, pushes to <span className="font-mono">{branch}</span>{" "}
          (and merged pull requests) trigger a new deployment version
          automatically.
        </p>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Webhook URL</Label>
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2 py-1.5">
            <code className="flex-1 truncate text-xs">
              {showUrl ? webhookUrl : "••••••••••••••••••••••••"}
            </code>
            <button
              type="button"
              onClick={() => setShowUrl((prev) => !prev)}
              className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              aria-label={showUrl ? "Hide webhook URL" : "Show webhook URL"}
              title={showUrl ? "Hide webhook URL" : "Show webhook URL"}
            >
              {showUrl ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => copy(webhookUrl, "url")}
              className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              aria-label="Copy webhook URL"
              title="Copy webhook URL"
            >
              {copied === "url" ? (
                <Check className="h-3.5 w-3.5 text-green-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Webhook secret</Label>
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2 py-1.5">
            <code className="flex-1 truncate text-xs">
              {showSecret ? secret : "••••••••••••••••••••••••"}
            </code>
            <button
              type="button"
              onClick={() => setShowSecret((prev) => !prev)}
              className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              aria-label={showSecret ? "Hide webhook secret" : "Show webhook secret"}
              title={showSecret ? "Hide webhook secret" : "Show webhook secret"}
            >
              {showSecret ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => copy(secret, "secret")}
              className="text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
              aria-label="Copy webhook secret"
              title="Copy webhook secret"
            >
              {copied === "secret" ? (
                <Check className="h-3.5 w-3.5 text-green-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
        {addWebhookUrl && (
          <Button asChild variant="outline" size="sm" className="w-full">
            <a href={addWebhookUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden="true" />
              Add webhook on GitHub
            </a>
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          {!addWebhookUrl && "In GitHub: Settings → Webhooks → Add webhook. "}
          Content type{" "}
          <span className="font-mono">application/json</span>, events{" "}
          <span className="font-mono">push</span> and{" "}
          <span className="font-mono">pull_request</span>.
        </p>
      </CardContent>
    </Card>
  );
}

function MachineCard({ machine }: { machine: Machine | null }) {
  if (!machine) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Server className="h-5 w-5" />
            Deployment machine
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Using the default ProdPilot server. Add and prepare a custom machine to
          deploy there instead.
        </CardContent>
      </Card>
    );
  }

  const specs = machine.specs;
  const ram = specs?.ram_mb
    ? `${(specs.ram_mb / 1024).toFixed(specs.ram_mb >= 1024 ? 1 : 0)} GB`
    : "—";

  const machineBadgeStyle =
    machine.status === "ready"
      ? "border-green-500/30 bg-green-500/15 text-green-600 dark:text-green-400"
      : machine.status === "preparing"
        ? "border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400"
        : machine.status === "failed"
          ? "border-red-500/30 bg-red-500/15 text-red-600 dark:text-red-400"
          : "border-border bg-muted text-muted-foreground";

  const machineDotStyle =
    machine.status === "ready"
      ? "bg-green-500"
      : machine.status === "preparing"
        ? "bg-amber-500 animate-pulse"
        : machine.status === "failed"
          ? "bg-red-500"
          : "bg-muted-foreground/60";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <Server className="h-5 w-5" />
            {machine.name}
          </CardTitle>
          <Badge
            variant="outline"
            className={cn("gap-1.5 px-2.5 py-0.5 capitalize", machineBadgeStyle)}
          >
            <span className={cn("h-2 w-2 rounded-full", machineDotStyle)} />
            {machine.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="font-mono text-xs text-muted-foreground">
          {machine.username}@{machine.host}:{machine.port}
        </p>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-md border border-border p-2">
            <Cpu className="mx-auto mb-1 h-4 w-4 text-muted-foreground" />
            <p className="text-xs text-muted-foreground">CPU</p>
            <p className="font-semibold">{specs?.cpu_cores ?? "—"} cores</p>
          </div>
          <div className="rounded-md border border-border p-2">
            <p className="mb-1 text-xs text-muted-foreground">RAM</p>
            <p className="font-semibold">{ram}</p>
          </div>
          <div className="rounded-md border border-border p-2">
            <p className="mb-1 text-xs text-muted-foreground">Disk</p>
            <p className="font-semibold">{specs?.storage_gb ?? "—"} GB</p>
          </div>
        </div>
        <div className="space-y-0.5 text-xs text-muted-foreground">
          <p>{specs?.os ?? "Unknown OS"}</p>
          <p>
            Node {specs?.node_version ?? "—"} · Nginx{" "}
            {specs?.nginx_version ?? "—"} · PM2 {specs?.pm2_version ?? "—"}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function EnvironmentVariables({
  projectData,
  showEnvDialog,
  setShowEnvDialog,
  newEnvKey,
  envVariables,
  setNewEnvKey,
  setMustRedeploy,
  setEnvVariables,
}: {
  projectData: ProjectDetailsData;
  showEnvDialog: boolean;
  setShowEnvDialog: (open: boolean) => void;
  newEnvKey: string;
  setNewEnvKey: (key: string) => void;
  setMustRedeploy: (value: boolean) => void;
  envVariables: EnvVariable[];
  setEnvVariables: Dispatch<SetStateAction<EnvVariable[]>>;
}) {
  const [editingEnvId, setEditingEnvId] = useState<string | null>(null);
  const [tempEnvValues, setTempEnvValues] = useState<Record<string, string>>(
    {},
  );
  const [newEnvValue, setNewEnvValue] = useState("");

  useEffect(() => {
    setEnvVariables(projectData.environments || []);
  }, [projectData.environments]);

  const addEnvVariable = () => {
    if (!newEnvKey.trim()) return;

    const isDuplicate = envVariables.some((v) => v.key === newEnvKey);
    if (isDuplicate) {
      alert("Duplicate key not allowed");
      return;
    }

    const newEnv: EnvVariable = {
      id: Date.now().toString(),
      key: newEnvKey,
      value: newEnvValue,
    };

    setEnvVariables((prev) => [...prev, newEnv]);
    setNewEnvKey("");
    setNewEnvValue("");
    setShowEnvDialog(false);
    setMustRedeploy(true);
  };

  const getEnvRowId = (env: EnvVariable) => env.id ?? env.key;

  const startEditEnv = (id: string) => {
    setEditingEnvId(id);
    setTempEnvValues((prev) => ({ ...prev, [id]: "" }));
  };

  const saveEnvEdit = (id: string) => {
    setEnvVariables((prev) =>
      prev.map((v) =>
        getEnvRowId(v) === id && tempEnvValues[id]?.trim()
          ? { ...v, value: tempEnvValues[id] }
          : v,
      ),
    );
    setEditingEnvId(null);
    setMustRedeploy(true);
  };

  const cancelEnvEdit = (id: string) => {
    setEditingEnvId(null);
    setTempEnvValues((prev) => {
      const newValues = { ...prev };
      delete newValues[id];
      return newValues;
    });
  };

  const deleteEnvVariable = (id: string) => {
    setEnvVariables((prev) => prev.filter((v) => getEnvRowId(v) !== id));
    setMustRedeploy(true);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-5 w-5" />
            Environment Variables
          </CardTitle>
          <Button
            onClick={() => setShowEnvDialog(true)}
            size="sm"
            variant="outline"
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {envVariables.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Terminal className="h-12 w-12 text-muted-foreground/50 mb-4" />
            <p className="text-muted-foreground">
              No environment variables configured
            </p>
          </div>
        ) : (
          <ScrollArea className="h-[300px]">
            <div className="space-y-3">
              {envVariables.map((envVar) => {
                const rowId = getEnvRowId(envVar);
                return (
                <div
                  key={rowId}
                  className="rounded-lg border border-border bg-muted/30 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-semibold">
                      {envVar.key}
                    </Label>
                    <div className="flex gap-1">
                      {editingEnvId === rowId ? (
                        <>
                          <Button
                            onClick={() => saveEnvEdit(rowId)}
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                          >
                            <Save className="h-3.5 w-3.5 text-green-500" />
                          </Button>
                          <Button
                            onClick={() => cancelEnvEdit(rowId)}
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            onClick={() => startEditEnv(rowId)}
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            onClick={() => deleteEnvVariable(rowId)}
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {editingEnvId === rowId ? (
                    <Input
                      value={tempEnvValues[rowId] || ""}
                      onChange={(e) =>
                        setTempEnvValues((prev) => ({
                          ...prev,
                          [rowId]: e.target.value,
                        }))
                      }
                      placeholder="Enter new value"
                      className="font-mono text-xs"
                    />
                  ) : (
                    <p className="text-xs font-mono break-all text-muted-foreground">
                      ••••••••••••••••••••
                    </p>
                  )}
                </div>
                );
              })}
            </div>
          </ScrollArea>
        )}
      </CardContent>
      <Dialog open={showEnvDialog} onOpenChange={setShowEnvDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Environment Variable</DialogTitle>
            <DialogDescription>
              Add a new environment variable. Changes will trigger a redeploy if
              required.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="env-key">Key</Label>
              <Input
                id="env-key"
                placeholder="API_KEY"
                value={newEnvKey}
                onChange={(e) => setNewEnvKey(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="env-value">Value</Label>
              <Input
                id="env-value"
                placeholder="your-secret-value"
                value={newEnvValue}
                onChange={(e) => setNewEnvValue(e.target.value)}
              />
            </div>
            {/TOKEN|SECRET|KEY|PASSWORD|API/i.test(newEnvKey) && (
              <div className="flex items-start gap-2 rounded-md border border-yellow-500/20 bg-yellow-500/10 p-3">
                <AlertCircle className="h-4 w-4 text-yellow-500 mt-0.5" />
                <p className="text-xs text-yellow-500">
                  This appears to be a sensitive value and will stay hidden
                  after saving.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowEnvDialog(false)}>
              Cancel
            </Button>
            <Button onClick={addEnvVariable}>Add Variable</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RuntimeLogs({
  projectId,
  onHide,
}: {
  projectId: string;
  onHide: () => void;
}) {
  const {
    logs: sseLogs,
    isConnected,
    error: logsError,
  } = useDeploymentLogs(projectId);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Terminal className="h-4 w-4" />
            Runtime Logs
            {isConnected && (
              <span className="text-xs font-normal text-green-500 ml-1">
                ● Live
              </span>
            )}
          </CardTitle>
          <Button variant="ghost" size="sm" onClick={onHide} className="h-7 gap-1.5 text-xs">
            <EyeOff className="h-3.5 w-3.5" />
            Hide Logs
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="max-h-[400px] overflow-y-auto pr-1">
          <div className="space-y-1.5 font-mono text-xs">
            {logsError && <div className="text-red-500 p-2">{logsError}</div>}
            {sseLogs.length === 0 ? (
              <div className="text-muted-foreground py-2">No logs available</div>
            ) : (
              sseLogs.map((log, i) => (
                <div
                  key={i}
                  className="flex gap-3 rounded border border-border bg-muted/30 px-2.5 py-1.5"
                >
                  <span className="text-muted-foreground whitespace-nowrap">
                    {log.timestamp
                      ? new Date(log.timestamp).toLocaleTimeString()
                      : ""}
                  </span>
                  <span className="flex-1 break-all">{log.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function DeploymentHistory({
  deployments,
  getStatusColor,
}: {
  deployments: Deployment[];
  getStatusColor: (status: DeploymentStatus) => string;
}) {
  const [selectedDeployment, setSelectedDeployment] = useState<string | null>(
    null,
  );

  const getStatusIcon = (status: ProjectStatus | DeploymentStatus) => {
    switch (status) {
      case "success":
        return <CheckCircle2 className="h-3.5 w-3.5" />;
      case "failed":
        return <XCircle className="h-3.5 w-3.5" />;
      case "pending":
        return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
      default:
        return null;
    }
  };

  const calculateDuration = (deployment: Deployment) => {
    if (typeof deployment.duration_ms === "number") {
      return Math.floor(deployment.duration_ms / 1000);
    }
    const created = new Date(deployment.createdAt);
    const updated = new Date(deployment.updatedAt);
    return Math.floor((updated.getTime() - created.getTime()) / 1000);
  };

  if (deployments.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <Clock className="h-9 w-9 text-muted-foreground/50 mb-3" />
        <p className="text-xs font-normal text-muted-foreground">
          No deployment history available
        </p>
      </div>
    );
  }

  return (
    <div className="max-h-[calc(100vh-18rem)] overflow-y-auto pr-1">
      <div className="space-y-3">
        {deployments.map((deployment, index) => (
          <div key={deployment._id} className="relative">
            {index < deployments.length - 1 && (
              <div className="absolute left-[13px] top-7 h-full w-px bg-border" />
            )}
            <div
              className={cn(
                "relative flex gap-3 rounded-lg border p-3 transition-colors cursor-pointer",
                selectedDeployment === deployment._id
                  ? "border bg-card"
                  : "hover:bg-accent/50",
              )}
              onClick={() =>
                setSelectedDeployment(
                  selectedDeployment === deployment._id ? null : deployment._id,
                )
              }
            >
              <div className="relative">
                <div
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full border",
                    getStatusColor(deployment.status),
                  )}
                >
                  {getStatusIcon(deployment.status)}
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium">
                      {deployment.version}
                    </span>
                    {deployment.last_commit && (
                      <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-normal">
                        {deployment.last_commit.sha.substring(0, 7)}
                      </code>
                    )}
                  </div>
                  <Badge
                    className={cn(
                      "border px-2 py-0 text-[11px] font-normal",
                      getStatusColor(deployment.status),
                    )}
                  >
                    {deployment.status}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs font-normal text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatTimestamp(new Date(deployment.createdAt))}
                  </span>
                  <span className="flex items-center gap-1">
                    <Zap className="h-3 w-3" />
                    {formatDuration(calculateDuration(deployment))}
                  </span>
                  <span className="flex items-center gap-1">
                    {deployment.trigger === "webhook" ? (
                      <Webhook className="h-3 w-3" />
                    ) : (
                      <GitBranch className="h-3 w-3" />
                    )}
                    {triggerLabel(deployment.trigger)}
                  </span>
                </div>

                {selectedDeployment === deployment._id && (
                  <div className="mt-3 space-y-1 text-xs font-normal">
                    <div>
                      <span className="text-muted-foreground">Deploy ID:</span>{" "}
                      <code className="ml-1.5 text-[11px] font-normal">
                        {deployment._id}
                      </code>
                    </div>
                    <div>
                      <span className="text-muted-foreground">
                        Full Timestamp:
                      </span>{" "}
                      <span className="ml-1.5">
                        {new Date(deployment.createdAt).toLocaleString()}
                      </span>
                    </div>
                    {deployment.last_commit && (
                      <>
                        <div>
                          <span className="text-muted-foreground">Commit:</span>{" "}
                          <span className="ml-1.5">
                            {deployment.last_commit.message}
                          </span>
                        </div>
                        <div className="flex justify-start items-center gap-1.5">
                          <span className="text-muted-foreground">Author:</span>{" "}
                          {deployment.last_commit.author?.avatar_url && (
                            <img
                              src={deployment.last_commit.author?.avatar_url}
                              alt=""
                              className="h-3.5 w-3.5 rounded-full"
                            />
                          )}
                          <span>
                            {deployment.last_commit.author?.name} (
                            {deployment.last_commit.author?.email})
                          </span>
                        </div>
                      </>
                    )}
                    {deployment.error && (
                      <div className="mt-2 rounded border border-red-500/30 bg-red-500/10 p-2 font-mono text-[11px] font-normal text-red-600 dark:text-red-400">
                        {deployment.error}
                      </div>
                    )}
                    {deployment.logs && (
                      <details className="mt-2 rounded-md border" onClick={(event) => event.stopPropagation()}>
                        <summary className="cursor-pointer px-2 py-1.5 font-medium">Build logs</summary>
                        <pre className="max-h-64 overflow-auto overscroll-contain whitespace-pre-wrap break-words border-t bg-muted/30 p-2 font-mono text-xs">
                          {deployment.logs}
                        </pre>
                      </details>
                    )}
                  </div>
                )}
              </div>

              <div>
                {selectedDeployment === deployment._id ? (
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DeploymentsAction({
  projectData,
  envVariables,
  setShowDeleteDialog,
  setDeleteConfirmName,
  setShowEnvDialog,
  isRedeploying,
  onRedeploy,
  fetchProjectDetails,
  canShowLogs,
  showRuntimeLogs,
  onToggleLogs,
}: {
  projectData: ProjectDetailsData;
  envVariables: EnvVariable[];
  setShowDeleteDialog: (show: boolean) => void;
  setDeleteConfirmName: (name: string) => void;
  setShowEnvDialog: (show: boolean) => void;
  isRedeploying: boolean;
  onRedeploy: (projectId: string) => Promise<void>;
  fetchProjectDetails: () => Promise<void>;
  canShowLogs: boolean;
  showRuntimeLogs: boolean;
  onToggleLogs: () => void;
}) {
  const handleDelete = () => {
    setDeleteConfirmName("");
    setShowDeleteDialog(true);
  };
  const syncEnv = async (environments: EnvVariable[]) => {
    try {
      const response = await fetch(
        `${BASE_URL}/deployment/${projectData._id}/sync`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "include",
          body: JSON.stringify({
            environments,
          }),
        },
      );
      const data = await response.json();
      console.log(data);
      await fetchProjectDetails();
    } catch (error) {
      console.log(error);
    }
  };

  const savedEnvMap = new Map(
    (projectData.environments || []).map((env) => [env.key, env.value]),
  );
  const hasEnvAddedOrModified = envVariables.some((env) => {
    if (!savedEnvMap.has(env.key)) return true;
    return savedEnvMap.get(env.key) !== env.value;
  });
  const isRedeployDisabled = isRedeploying || !hasEnvAddedOrModified;

  return (
    <>
      <Seo
        title="Deployment Details"
        description="Live deployment logs and configuration for your project."
        noindex
      />
      <header className="border-b border-border ">
      <div className="container mx-auto py-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-6 w-6 text-green-500" />
              <h1 className="text-2xl font-bold">{projectData.name}</h1>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge status={projectData.status} />
              <ProjectTypeBadge type={projectData.type} />
              {projectData.type !== "static" &&
                projectData.package_manager && (
                  <Badge
                    variant="outline"
                    className="gap-1.5 border-border bg-card px-2.5 py-1 font-medium"
                  >
                    {PACKAGE_MANAGER_IMAGES[projectData.package_manager] && (
                      <img
                        src={PACKAGE_MANAGER_IMAGES[projectData.package_manager]}
                        alt={projectData.package_manager}
                        width={16}
                        height={16}
                        className="object-contain"
                      />
                    )}
                    <span className="capitalize">
                      {projectData.package_manager}
                    </span>
                  </Badge>
                )}
            </div>
          </div>
          {projectData.status === "active" && projectData.production_url && (
            <a
              href={projectData.production_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              <ExternalLink className="h-4 w-4" />
              Visit Site
            </a>
          )}
        </div>

        <div className="mt-4 flex gap-2">
          {(projectData.status === "active" ||
            projectData.status === "failed") && (
            <Button
              disabled={isRedeployDisabled}
              onClick={() => onRedeploy(projectData._id)}
              variant={isRedeployDisabled ? "secondary" : "default"}
              size="sm"
              title={
                !hasEnvAddedOrModified
                  ? "Add or modify an environment variable to enable redeploy"
                  : undefined
              }
              className={cn(
                isRedeployDisabled &&
                  "!cursor-not-allowed border border-border/80 bg-muted/70 text-muted-foreground shadow-none opacity-70 hover:bg-muted/70 hover:opacity-70 disabled:pointer-events-auto disabled:!cursor-not-allowed disabled:opacity-70",
              )}
            >
              {isRedeploying ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Redeploying...
                </>
              ) : (
                <span className="inline-flex items-center gap-2">
                  {hasEnvAddedOrModified ? (
                    <span className="flex items-center justify-center w-3 h-3 rounded-full bg-amber-500/20 animate-pulse backdrop-brightness-100">
                      <span className="inline-block w-2 h-2 rounded-full bg-amber-500"></span>
                    </span>
                  ) : (
                    <span className="inline-block w-2 h-2 rounded-full bg-muted-foreground/40"></span>
                  )}
                  Redeploy
                </span>
              )}
            </Button>
          )}
          <Button
            onClick={() => setShowEnvDialog(true)}
            variant="outline"
            size="sm"
          >
            <Settings className="mr-2 h-4 w-4" />
            Add Env
          </Button>
          <Button
            disabled={
              isRedeploying ||
              JSON.stringify(projectData.environments) ===
                JSON.stringify(envVariables)
            }
            onClick={() => syncEnv(envVariables)}
            variant="outline"
            size="sm"
          >
            <CalendarSyncIcon className="mr-2 h-4 w-4" />
            Sync Env
          </Button>
          {canShowLogs && (
            <Button onClick={onToggleLogs} variant="outline" size="sm">
              <Terminal className="mr-2 h-4 w-4" />
              {showRuntimeLogs ? "Hide Logs" : "Show Logs"}
            </Button>
          )}
          <Button
            onClick={handleDelete}
            variant="outline"
            size="sm"
            className="text-destructive bg-transparent"
          >
            <Trash2 className="mr-2 h-4 w-4" />
            Delete
          </Button>
        </div>
      </div>
    </header>
    </>
  );
}
