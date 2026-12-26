import { useCallback, useEffect, useRef, useState } from "react";
import type { DeploymentResult, DeploymentTrigger } from "@/types";
import { BASE_URL } from "@/lib/api";

export interface EventCommitInfo {
  sha?: string;
  message?: string;
  author?: {
    name?: string;
    email?: string;
    avatar_url?: string;
  };
}

export interface WebhookActivityEvent {
  type: "webhook_received";
  id: string;
  projectId: string;
  timestamp: string;
  event: string;
  action: "accepted" | "ignored" | "ping" | "queued";
  message: string;
  branch?: string;
  commit?: EventCommitInfo;
}

export interface DeployStartedEvent {
  type: "deploy_started";
  id: string;
  projectId: string;
  timestamp: string;
  deploymentId: string;
  trigger: DeploymentTrigger;
  version: string;
  branch?: string;
  commit?: EventCommitInfo;
}

export interface DeployFinishedEvent {
  type: "deploy_finished";
  id: string;
  projectId: string;
  timestamp: string;
  deploymentId: string;
  trigger: DeploymentTrigger;
  version: string;
  status: "success" | "failed";
  duration_ms: number;
  error?: string;
  production_url?: string;
}

export type ProjectActivityRecord =
  | WebhookActivityEvent
  | DeployStartedEvent
  | DeployFinishedEvent;

export interface ActiveDeploymentInfo {
  deploymentId: string;
  trigger: DeploymentTrigger;
  version: string;
  branch?: string;
  commit?: EventCommitInfo;
  startedAt: string;
}

interface InitPayload {
  type: "init";
  projectId: string;
  deploying: boolean;
  activeDeployment: (ActiveDeploymentInfo & { logs?: string }) | null;
  recentEvents: ProjectActivityRecord[];
}

interface DeployLogPayload {
  type: "deploy_log";
  projectId: string;
  deploymentId: string;
  chunk: string;
  timestamp: string;
}

type IncomingEvent = InitPayload | ProjectActivityRecord | DeployLogPayload;

export function useProjectEvents(
  projectId: string | undefined,
  onProjectChanged?: () => void,
) {
  const [connected, setConnected] = useState(false);
  const [activeDeployment, setActiveDeployment] =
    useState<ActiveDeploymentInfo | null>(null);
  const [liveLogs, setLiveLogs] = useState<string[]>([]);
  const [liveResult, setLiveResult] = useState<DeploymentResult | null>(null);
  const [recentEvents, setRecentEvents] = useState<ProjectActivityRecord[]>([]);
  const [bannerEvent, setBannerEvent] = useState<ProjectActivityRecord | null>(
    null,
  );

  const onProjectChangedRef = useRef(onProjectChanged);
  onProjectChangedRef.current = onProjectChanged;

  const logBufferRef = useRef("");
  const activeIdRef = useRef<string | null>(null);

  const dismissBanner = useCallback(() => {
    setBannerEvent(null);
  }, []);

  const clearLiveLogs = useCallback(() => {
    logBufferRef.current = "";
    setLiveLogs([]);
    setLiveResult(null);
  }, []);

  useEffect(() => {
    if (!projectId) return;

    logBufferRef.current = "";
    activeIdRef.current = null;
    setActiveDeployment(null);
    setLiveLogs([]);
    setLiveResult(null);
    setRecentEvents([]);
    setBannerEvent(null);

    const source = new EventSource(
      `${BASE_URL}/deployment/${projectId}/events`,
      { withCredentials: true },
    );

    source.onopen = () => {
      setConnected(true);
    };

    source.onerror = () => {
      setConnected(false);
    };

    source.onmessage = (event) => {
      let data: IncomingEvent;
      try {
        data = JSON.parse(event.data) as IncomingEvent;
      } catch {
        return;
      }

      if (data.type === "init") {
        const previousId = activeIdRef.current;
        setConnected(true);
        setRecentEvents(data.recentEvents ?? []);
        activeIdRef.current = data.activeDeployment?.deploymentId ?? null;
        if (data.activeDeployment) {
          const { logs = "", ...info } = data.activeDeployment;
          setActiveDeployment(info);
          setLiveResult(null);
          if (logs) {
            const lines = logs.split("\n");
            logBufferRef.current = lines.pop() || "";
            setLiveLogs(lines.slice(-2000));
          } else {
            logBufferRef.current = "";
            setLiveLogs([]);
          }
        } else {
          setActiveDeployment(null);
          if (previousId) {
            logBufferRef.current = "";
            setLiveLogs([]);
            setLiveResult(null);
            const finished = data.recentEvents?.find((item) =>
              item.type === "deploy_finished" && item.deploymentId === previousId,
            );
            if (finished) {
              setBannerEvent(finished);
              onProjectChangedRef.current?.();
            }
          }
        }
        return;
      }

      if (data.type === "webhook_received") {
        setRecentEvents((prev) => [data, ...prev].slice(0, 25));
        setBannerEvent(data);
        onProjectChangedRef.current?.();
        return;
      }

      if (data.type === "deploy_started") {
        logBufferRef.current = "";
        activeIdRef.current = data.deploymentId;
        setActiveDeployment({
          deploymentId: data.deploymentId,
          trigger: data.trigger,
          version: data.version,
          branch: data.branch,
          commit: data.commit,
          startedAt: data.timestamp,
        });
        setLiveLogs([`> Starting ${triggerLabel(data.trigger)} (${data.version})...`]);
        setLiveResult(null);
        setRecentEvents((prev) => [data, ...prev].slice(0, 25));
        setBannerEvent(data);
        onProjectChangedRef.current?.();
        return;
      }

      if (data.type === "deploy_log") {
        if (data.deploymentId !== activeIdRef.current) return;
        logBufferRef.current += data.chunk;
        const lines = logBufferRef.current.split("\n");
        logBufferRef.current = lines.pop() || "";
        if (lines.length > 0) {
          setLiveLogs((prev) => [...prev, ...lines].slice(-2000));
        }
        return;
      }

      if (data.type === "deploy_finished") {
        setRecentEvents((prev) => [data, ...prev].slice(0, 25));
        if (activeIdRef.current && data.deploymentId !== activeIdRef.current) return;
        activeIdRef.current = null;
        if (data.trigger === "webhook") {
          setLiveLogs([]);
        } else if (logBufferRef.current.trim()) {
          const tail = logBufferRef.current;
          setLiveLogs((prev) => [...prev, tail]);
        }
        logBufferRef.current = "";
        setActiveDeployment(null);
        setBannerEvent(data);
        setLiveResult(
          data.trigger === "webhook"
            ? null
            : data.status === "success"
            ? {
                status: "success",
                projectId: data.projectId,
                url: data.production_url,
              }
            : {
                status: "error",
                message:
                  data.error ||
                  "Redeploy failed. Check the logs above for details.",
              },
        );
        onProjectChangedRef.current?.();
      }
    };

    return () => {
      source.close();
      setConnected(false);
    };
  }, [projectId]);

  return {
    connected,
    activeDeployment,
    liveLogs,
    liveResult,
    recentEvents,
    bannerEvent,
    dismissBanner,
    clearLiveLogs,
  };
}

export function triggerLabel(trigger?: DeploymentTrigger): string {
  switch (trigger) {
    case "webhook":
      return "GitHub webhook redeploy";
    case "env-sync":
      return "Environment sync redeploy";
    case "redeploy":
      return "Manual redeploy";
    case "manual":
      return "Initial deployment";
    default:
      return "Deployment";
  }
}
