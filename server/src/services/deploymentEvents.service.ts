import crypto from "crypto";
import { EventEmitter } from "events";
import type { DeploymentTrigger } from "../models/Deployment";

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

export interface DeployLogEvent {
  type: "deploy_log";
  projectId: string;
  deploymentId: string;
  chunk: string;
  timestamp: string;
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

export type ProjectRealtimeEvent =
  | WebhookActivityEvent
  | DeployStartedEvent
  | DeployLogEvent
  | DeployFinishedEvent;

export type ProjectActivityRecord =
  | WebhookActivityEvent
  | DeployStartedEvent
  | DeployFinishedEvent;

export interface ActiveDeploymentState {
  deploymentId: string;
  trigger: DeploymentTrigger;
  version: string;
  branch?: string;
  commit?: EventCommitInfo;
  startedAt: string;
  logs: string;
}

export interface ProjectEventSnapshot {
  activeDeployment: ActiveDeploymentState | null;
  recentEvents: ProjectActivityRecord[];
}

const MAX_RECENT_EVENTS = 25;
const MAX_ACTIVE_LOG_BYTES = 64 * 1024;

class DeploymentEventBus {
  private emitter = new EventEmitter();
  private recentByProject = new Map<string, ProjectActivityRecord[]>();
  private activeByProject = new Map<string, ActiveDeploymentState>();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  private pushActivity(projectId: string, record: ProjectActivityRecord) {
    const existing = this.recentByProject.get(projectId) ?? [];
    const next = [record, ...existing].slice(0, MAX_RECENT_EVENTS);
    this.recentByProject.set(projectId, next);
  }

  emitWebhook(
    projectId: string,
    payload: Omit<WebhookActivityEvent, "type" | "id" | "projectId" | "timestamp">,
  ): WebhookActivityEvent {
    const event: WebhookActivityEvent = {
      type: "webhook_received",
      id: crypto.randomUUID(),
      projectId,
      timestamp: new Date().toISOString(),
      ...payload,
    };
    this.pushActivity(projectId, event);
    this.emitter.emit(projectId, event);
    return event;
  }

  emitDeployStarted(
    projectId: string,
    payload: Omit<DeployStartedEvent, "type" | "id" | "projectId" | "timestamp">,
  ): DeployStartedEvent {
    const timestamp = new Date().toISOString();
    const event: DeployStartedEvent = {
      type: "deploy_started",
      id: crypto.randomUUID(),
      projectId,
      timestamp,
      ...payload,
    };
    this.activeByProject.set(projectId, {
      deploymentId: payload.deploymentId,
      trigger: payload.trigger,
      version: payload.version,
      branch: payload.branch,
      commit: payload.commit,
      startedAt: timestamp,
      logs: "",
    });
    this.pushActivity(projectId, event);
    this.emitter.emit(projectId, event);
    return event;
  }

  emitDeployLog(projectId: string, deploymentId: string, chunk: string) {
    const active = this.activeByProject.get(projectId);
    if (active && active.deploymentId === deploymentId) {
      active.logs += chunk;
      if (active.logs.length > MAX_ACTIVE_LOG_BYTES) {
        active.logs = active.logs.slice(-MAX_ACTIVE_LOG_BYTES);
      }
    }
    const event: DeployLogEvent = {
      type: "deploy_log",
      projectId,
      deploymentId,
      chunk,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit(projectId, event);
  }

  emitDeployFinished(
    projectId: string,
    payload: Omit<DeployFinishedEvent, "type" | "id" | "projectId" | "timestamp">,
  ): DeployFinishedEvent {
    const active = this.activeByProject.get(projectId);
    if (active && active.deploymentId === payload.deploymentId) {
      this.activeByProject.delete(projectId);
    }
    const event: DeployFinishedEvent = {
      type: "deploy_finished",
      id: crypto.randomUUID(),
      projectId,
      timestamp: new Date().toISOString(),
      ...payload,
    };
    this.pushActivity(projectId, event);
    this.emitter.emit(projectId, event);
    return event;
  }

  getSnapshot(projectId: string): ProjectEventSnapshot {
    const active = this.activeByProject.get(projectId) ?? null;
    return {
      activeDeployment: active ? { ...active } : null,
      recentEvents: [...(this.recentByProject.get(projectId) ?? [])],
    };
  }

  subscribe(
    projectId: string,
    listener: (event: ProjectRealtimeEvent) => void,
  ): () => void {
    this.emitter.on(projectId, listener);
    return () => {
      this.emitter.off(projectId, listener);
    };
  }
}

export const deploymentEvents = new DeploymentEventBus();
