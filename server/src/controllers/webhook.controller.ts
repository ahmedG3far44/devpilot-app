import crypto from "crypto";
import { Request, Response } from "express";
import mongoose from "mongoose";

import Project from "../models/Project";
import { DeploymentCommit, executeRedeploy } from "../services/deployment.service";
import { deploymentEvents } from "../services/deploymentEvents.service";

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function normalizeRepoUrl(url?: string): string {
  return (url || "")
    .toLowerCase()
    .trim()
    .replace(/\.git$/, "")
    .replace(/\/$/, "");
}

function commitFromPush(payload: any): DeploymentCommit | null {
  const head = payload?.head_commit;
  if (!head?.id) return null;
  return {
    sha: head.id,
    message: head.message || "Push to branch",
    author: {
      name: head.author?.name || payload.pusher?.name || "Unknown",
      email: head.author?.email || payload.pusher?.email || "unknown@github.com",
      date: head.timestamp || new Date().toISOString(),
      avatar_url: payload.sender?.avatar_url || "",
    },
  };
}

function commitFromPullRequest(payload: any): DeploymentCommit | null {
  const pr = payload?.pull_request;
  if (!pr) return null;
  return {
    sha: pr.merge_commit_sha || pr.head?.sha || "",
    message: `Merge pull request #${pr.number}: ${pr.title}`,
    author: {
      name: payload.sender?.login || "Unknown",
      email: `${payload.sender?.login || "unknown"}@users.noreply.github.com`,
      date: new Date().toISOString(),
      avatar_url: payload.sender?.avatar_url || "",
    },
  };
}

/**
 * GitHub webhook receiver. The project id is part of the URL and the payload
 * must be signed with the project's webhook secret.
 */
export const githubWebhook = async (req: RawBodyRequest, res: Response) => {
  const { project_id } = req.params;
  if (!mongoose.isValidObjectId(project_id)) {
    return res.status(400).json({ error: "Invalid project id" });
  }

  const project = await Project.findById(project_id);
  if (!project) {
    return res.status(404).json({ error: "Project not found" });
  }

  const rawBody =
    req.rawBody ??
    (Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {})));

  const signature = req.header("x-hub-signature-256");
  const expectedSignature =
    "sha256=" +
    crypto.createHmac("sha256", project.webhook_secret).update(rawBody).digest("hex");

  if (!signature || !safeEqual(signature, expectedSignature)) {
    return res.status(401).json({ error: "Invalid webhook signature" });
  }

  const event = req.header("x-github-event") || "unknown";
  const payload = req.body && typeof req.body === "object" ? req.body : {};
  const projectIdStr = String(project._id);

  // Signature matched — record that GitHub webhooks are configured correctly.
  await Project.updateOne(
    { _id: project._id },
    { $set: { webhook_verified_at: new Date() } },
  );

  if (event === "ping") {
    deploymentEvents.emitWebhook(projectIdStr, {
      event: "ping",
      action: "ping",
      message: "GitHub webhook ping verified successfully",
      branch: project.branch,
    });
    return res.json({ ok: true, message: "Webhook configured" });
  }

  if (!project.auto_deploy) {
    deploymentEvents.emitWebhook(projectIdStr, {
      event,
      action: "ignored",
      message: "Ignored: auto-deploy is currently disabled",
      branch: project.branch,
    });
    return res.status(200).json({ ok: true, ignored: "auto-deploy disabled" });
  }

  let commit: DeploymentCommit | null = null;

  if (event === "push") {
    const expectedRef = `refs/heads/${project.branch || "main"}`;
    if (payload.ref !== expectedRef) {
      deploymentEvents.emitWebhook(projectIdStr, {
        event,
        action: "ignored",
        message: `Ignored push to ${payload.ref || "unknown ref"} (watching ${expectedRef})`,
        branch: typeof payload.ref === "string" ? payload.ref.replace(/^refs\/heads\//, "") : undefined,
      });
      return res.status(200).json({ ok: true, ignored: `not ${expectedRef}` });
    }
    if (payload.deleted) {
      deploymentEvents.emitWebhook(projectIdStr, {
        event,
        action: "ignored",
        message: "Ignored branch deletion event",
        branch: project.branch,
      });
      return res.status(200).json({ ok: true, ignored: "branch deleted" });
    }
    if (
      payload.repository?.clone_url &&
      normalizeRepoUrl(payload.repository.clone_url) !==
        normalizeRepoUrl(project.clone_url)
    ) {
      deploymentEvents.emitWebhook(projectIdStr, {
        event,
        action: "ignored",
        message: "Ignored: repository URL mismatch",
        branch: project.branch,
      });
      return res.status(200).json({ ok: true, ignored: "repository mismatch" });
    }
    commit = commitFromPush(payload);
  } else if (event === "pull_request") {
    if (payload.action !== "closed" || !payload.pull_request?.merged) {
      deploymentEvents.emitWebhook(projectIdStr, {
        event,
        action: "ignored",
        message: `Ignored PR event (${payload.action || "unmerged"})`,
        branch: payload.pull_request?.base?.ref,
      });
      return res.status(200).json({ ok: true, ignored: "pull request not merged" });
    }
    if (payload.pull_request?.base?.ref !== (project.branch || "main")) {
      deploymentEvents.emitWebhook(projectIdStr, {
        event,
        action: "ignored",
        message: `Ignored PR merged into ${payload.pull_request?.base?.ref || "unknown"} (watching ${project.branch || "main"})`,
        branch: payload.pull_request?.base?.ref,
      });
      return res.status(200).json({ ok: true, ignored: "target branch mismatch" });
    }
    commit = commitFromPullRequest(payload);
  } else {
    deploymentEvents.emitWebhook(projectIdStr, {
      event,
      action: "ignored",
      message: `Ignored unsupported GitHub event "${event}"`,
      branch: project.branch,
    });
    return res.status(200).json({ ok: true, ignored: `unsupported event ${event}` });
  }

  if (!commit || !commit.sha) {
    deploymentEvents.emitWebhook(projectIdStr, {
      event,
      action: "ignored",
      message: "Ignored: no commit found in webhook payload",
      branch: project.branch,
    });
    return res.status(200).json({ ok: true, ignored: "no commit in payload" });
  }

  if (project.last_commit_sha && project.last_commit_sha === commit.sha) {
    deploymentEvents.emitWebhook(projectIdStr, {
      event,
      action: "ignored",
      message: `Ignored: commit ${commit.sha.slice(0, 7)} is already deployed`,
      branch: project.branch,
      commit: {
        sha: commit.sha,
        message: commit.message,
        author: commit.author,
      },
    });
    return res.status(200).json({ ok: true, ignored: "commit already deployed" });
  }

  if (project.deploying) {
    deploymentEvents.emitWebhook(projectIdStr, {
      event,
      action: "queued",
      message: `Webhook received for ${commit.sha.slice(0, 7)}, but a deployment is already running`,
      branch: project.branch,
      commit: {
        sha: commit.sha,
        message: commit.message,
        author: commit.author,
      },
    });
    return res.status(202).json({ ok: true, queued: false, message: "deployment already running" });
  }

  deploymentEvents.emitWebhook(projectIdStr, {
    event,
    action: "accepted",
    message: `GitHub ${event} triggered redeploy for ${commit.sha.slice(0, 7)}`,
    branch: project.branch,
    commit: {
      sha: commit.sha,
      message: commit.message,
      author: commit.author,
    },
  });

  // Acknowledge immediately: GitHub expects a fast response while the build can
  // take minutes.
  res.status(202).json({
    ok: true,
    accepted: true,
    commit: commit.sha.slice(0, 7),
    branch: project.branch,
  });

  void executeRedeploy(project, {
    trigger: "webhook",
    commit,
    branch: project.branch,
  }).catch((error) => {
    console.error(
      `[Webhook Deploy] ${project.name} failed to start:`,
      error instanceof Error ? error.message : error,
    );
  });
};
