import crypto from "crypto";
import { Response } from "express";
import mongoose from "mongoose";

import env from "../config/env";
import Deployment from "../models/Deployment";
import Machine from "../models/Machine";
import Project, { IProject } from "../models/Project";
import { AppError } from "../middlewares/errorHandler";
import {
  AuthRequest,
  RedeploySchema,
  SyncEnvSchema,
  deploySchema,
} from "../types";
import { buildDeployCommand, PackageManagerEnumType } from "../utils/generateCommand";
import { getLastCommit } from "../utils/getUser";
import { buildSyncScriptsScript } from "../utils/prepareScript";
import {
  DeploymentCommit,
  executeRedeploy,
  fallbackCommit,
} from "../services/deployment.service";
import { deleteProjectCompletely } from "../services/project.service";
import { deploymentEvents } from "../services/deploymentEvents.service";
import { nextVersionForCommit } from "../utils/versioning";
import {
  buildRemoteEnvPrefix,
  execRemote,
  openConnection,
  resolveDefaultConnection,
  resolveHostIpv4,
  resolveMachineConnection,
  resolveProjectConnection,
  runScriptRemote,
  shellQuote,
  waitForReady,
  withConnection,
} from "../utils/ssh";

function commitFromGithub(lastCommit: any): DeploymentCommit | null {
  if (!lastCommit?.sha) return null;
  return {
    sha: lastCommit.sha,
    message: lastCommit.message || "Commit",
    author: {
      name: lastCommit.author?.name || "Unknown",
      email: lastCommit.author?.email || "unknown@github.com",
      date: lastCommit.author?.date || new Date().toISOString(),
      avatar_url: lastCommit.author?.avatar_url || "",
    },
  };
}

function toDeploymentCommitFields(commit: DeploymentCommit | null) {
  if (!commit) return undefined;
  return {
    sha: commit.sha || "unknown",
    message: commit.message,
    commit_date: new Date(commit.author.date),
    author: commit.author,
  };
}

async function findProjectForRequest(
  req: AuthRequest,
  projectId: string,
): Promise<IProject> {
  if (!req.dbUser) throw new AppError("Unauthorized", 401);
  if (!mongoose.isValidObjectId(projectId)) {
    throw new AppError("Invalid project id", 400);
  }

  const project = await Project.findById(projectId);
  if (!project) throw new AppError("Project not found", 404);

  if (!req.dbUser.isAdmin && project.username !== req.dbUser.username) {
    throw new AppError("You do not have access to this project", 403);
  }
  return project;
}

function getWebhookUrl(req: AuthRequest, projectId: string): string {
  return `${req.protocol}://${req.get("host")}/api/webhooks/github/${projectId}`;
}

export const deployProject = async (req: AuthRequest, res: Response) => {
  const user = req.user;
  const token = req.cookies.access_token as string | undefined;

  const parse = deploySchema.safeParse(req.body);
  if (!parse.success) {
    return res.status(400).json({ errors: parse.error.flatten() });
  }
  const data = parse.data;
  if (!user || !req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  let machine = null;
  let connection;
  const requestedMachineId =
    data.machine && data.machine.trim() && data.machine.trim() !== "default"
      ? data.machine.trim()
      : "";
  try {
    if (requestedMachineId) {
      if (!mongoose.isValidObjectId(requestedMachineId)) {
        return res.status(400).json({ error: "Invalid machine id" });
      }
      machine = req.dbUser.isAdmin
        ? await Machine.findById(requestedMachineId)
        : await Machine.findOne({
            _id: requestedMachineId,
            owner: req.dbUser._id,
          });
      if (!machine) {
        return res.status(400).json({ error: "Machine not found" });
      }
      connection = await resolveMachineConnection(machine);
    } else {
      connection = await resolveDefaultConnection();
    }
  } catch (error) {
    return res.status(400).json({
      error: error instanceof Error ? error.message : "Cannot connect to machine",
    });
  }

  const serverTypes = ["next", "express", "nest"];
  const normalizedName = data.name.toLowerCase().trim();
  const existingProject = await Project.findOne({
    name: normalizedName,
    username: req.dbUser.username,
  });

  const machineScope = machine
    ? { machine: machine._id }
    : { machine: { $exists: false } };

  let assignedPort = data.port;
  if (serverTypes.includes(data.type)) {
    const sameMachine =
      existingProject &&
      String(existingProject.machine ?? "") === String(machine?._id ?? "");
    if (sameMachine && existingProject.port) {
      assignedPort = existingProject.port;
    } else {
      const existingServers = await Project.find({
        type: { $in: serverTypes },
        ...machineScope,
      })
        .select("port")
        .lean();
      const usedPorts = new Set(
        existingServers
          .map((item) => item.port)
          .filter((port): port is number => typeof port === "number"),
      );
      let candidate = 5000;
      while (usedPorts.has(candidate)) {
        candidate += 1;
      }
      assignedPort = candidate;
    }
  }

  const lastCommitRaw = token
    ? await getLastCommit(token, data.name, user.username).catch(() => null)
    : null;
  const commit = commitFromGithub(lastCommitRaw);

  const version = existingProject
    ? nextVersionForCommit(existingProject.version, commit?.message).version
    : "v1.0.0";

  const hostIp = await resolveHostIpv4(connection.host);

  const command = buildDeployCommand(
    {
      name: data.name,
      clone_url: data.repo,
      type: data.type,
      branch: data.branch,
      package_manager: data.package_manager as PackageManagerEnumType,
      main_dir: data.main_dir,
      run_script: data.run_script,
      typescript: data.typescript,
      port: assignedPort,
      build_script: data.build_script,
      environments: data.environments,
    },
    {
      hostIp,
      domain: env.DOMAIN,
      cfZoneId: env.CF_ZONE_ID,
      cfToken: env.CF_API_TOKEN,
      email: env.EMAIL,
      version,
    },
  );

  const sanitizedCommand = command
    .replace(/(--cf_token\s+)'[^']*'/g, "$1'[REDACTED]'")
    .replace(/(--env_b64\s+)'[^']*'/g, "$1'[REDACTED]'");

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();

  const targetLabel = connection.machineName || connection.host;
  res.write(
    `Connecting to ${targetLabel} (${connection.username}@${connection.host}:${connection.port})...\n`,
  );

  let client: ReturnType<typeof openConnection> | undefined;
  try {
    client = openConnection(connection);
    await waitForReady(client);
    res.write(`Connected to ${targetLabel}. Preparing deployment scripts...\n`);

    const syncScript = buildSyncScriptsScript({
      scriptsPath: connection.scriptsPath,
      sudoPassword: connection.password,
    });
    const syncResult = await runScriptRemote(client, syncScript);
    if (syncResult.code !== 0) {
      const syncErr =
        syncResult.error.trim() ||
        syncResult.output.trim() ||
        `Exit code ${syncResult.code}`;
      res.write(`\nERR: Failed to sync deployment scripts on ${targetLabel}: ${syncErr}\n`);
      res.write(`\nDEPLOY_STATUS:FAILED\n`);
      return;
    }

    res.write(`Scripts synced. Running deployment on ${targetLabel}...\n`);

    const envPrefix = buildRemoteEnvPrefix(connection, {
      DEVPILOT_GIT_TOKEN_B64: token
        ? Buffer.from(token, "utf8").toString("base64")
        : undefined,
    });

    const result = await execRemote(
      client,
      `cd ${shellQuote(connection.scriptsPath)} && ${envPrefix}${command}`,
      (chunk) => res.write(chunk),
    );

    if (result.code !== 0) {
      res.write(`\nCommand finished (exit=${result.code})\n`);
      res.write(`\nDEPLOY_STATUS:FAILED\n`);
      return;
    }

    res.write(`\nCommand finished (exit=0)\n`);

    const domain = env.DOMAIN || "localhost";
    const projectPayload = {
      name: normalizedName,
      clone_url: data.repo.trim(),
      run_script:
        data.run_script?.trim() ??
        existingProject?.run_script ??
        "npm run start",
      build_script:
        data.build_script?.trim() ??
        existingProject?.build_script ??
        "n/a",
      port: assignedPort,
      main_dir:
        data.main_dir?.trim() ??
        existingProject?.main_dir ??
        "./",
      type: data.type.toLowerCase().trim(),
      typescript: data.typescript ?? existingProject?.typescript ?? false,
      is_deployed: true,
      environments: data.environments ?? [],
      status: "active" as const,
      username: req.dbUser.username,
      user: req.dbUser._id,
      production_url:
        data.type === "express" || data.type === "nest"
          ? `https://api.${normalizedName}.${domain}`
          : `https://${normalizedName}.${domain}`,
      command: sanitizedCommand,
      package_manager: data.package_manager,
      branch: data.branch?.trim() || "main",
      version,
      ...(machine ? { machine: machine._id } : {}),
      auto_deploy: data.auto_deploy ?? existingProject?.auto_deploy ?? false,
      webhook_secret:
        existingProject?.webhook_secret ?? crypto.randomBytes(24).toString("hex"),
      last_commit_sha: commit?.sha || undefined,
      last_deployed_at: new Date(),
      deploying: false,
    };

    const updateDoc = machine
      ? { $set: projectPayload }
      : { $set: projectPayload, $unset: { machine: 1 as const } };

    const savedProject = await Project.findOneAndUpdate(
      { name: normalizedName, username: req.dbUser.username },
      updateDoc,
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );

    if (!savedProject) {
      throw new Error("Failed to persist project");
    }

    await Deployment.create({
      project: savedProject._id,
      project_name: savedProject.name,
      version,
      status: "success",
      trigger: "manual",
      username: req.dbUser.username,
      user: req.dbUser._id,
      commit_sha: commit?.sha || undefined,
      branch: savedProject.branch,
      last_commit: toDeploymentCommitFields(
        commit ?? fallbackCommit("Initial deployment", req.dbUser.username),
      ),
      logs: result.output.slice(-64 * 1024),
    });

    res.write(`\nDEPLOY_STATUS:SUCCESS\n`);
    res.write(`PROJECT_ID:${savedProject.id}\n`);
    res.write(`VERSION:${version}\n`);
    res.write(`PRODUCTION_URL:${savedProject.production_url}\n`);
  } catch (error) {
    res.write(
      `\nERR: ${error instanceof Error ? error.message : "Deployment failed"}\n`,
    );
    res.write(`DEPLOY_STATUS:FAILED\n`);
  } finally {
    client?.end();
    res.end();
  }
};

export const getDeployments = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    if (!req.dbUser) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const skip = (page - 1) * limit;

    const filter = { username: req.dbUser.username };
    const deployments = await Deployment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select("-__v")
      .lean();

    const total = await Deployment.countDocuments(filter);

    res.status(200).json({
      deployments,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    res.status(500).json({
      error: "Failed to fetch deployments",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const getProjectDetails = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);

    const deployments = await Deployment.find({
      $or: [
        { project: project._id },
        { project_name: project.name, username: project.username },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(100);

    const machine = project.machine
      ? await Machine.findById(project.machine).select(
          "name host port username status specs scripts_path",
        )
      : null;

    res.status(200).json({
      data: {
        project,
        deployments,
        machine,
        webhook: {
          url: getWebhookUrl(req, String(project._id)),
          secret: project.webhook_secret,
          auto_deploy: project.auto_deploy,
          branch: project.branch,
          verified: Boolean(project.webhook_verified_at),
          verified_at: project.webhook_verified_at ?? null,
        },
      },
      success: true,
      message: "Project details fetched successfully",
    });
  } catch (error) {
    const status = error instanceof AppError ? error.statusCode : 500;
    res.status(status).json({
      error: "Failed to fetch project details",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const reDeployProject = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  let project: IProject;
  try {
    project = await findProjectForRequest(req, req.params.project_id);
  } catch (error) {
    res
      .status(error instanceof AppError ? error.statusCode : 500)
      .json({ error: error instanceof Error ? error.message : "Failed" });
    return;
  }

  if (!req.dbUser) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parse = RedeploySchema.safeParse(req.body ?? {});
  if (!parse.success) {
    res.status(400).json({ errors: parse.error.flatten() });
    return;
  }
  const data = parse.data;

  project.branch = data.branch ?? project.branch ?? "main";
  project.package_manager =
    data.package_manager ?? project.package_manager ?? "npm";
  project.main_dir = data.main_dir ?? project.main_dir ?? "./";
  project.run_script = data.run_script ?? project.run_script ?? "npm run start";
  project.build_script =
    data.build_script ?? project.build_script ?? "npm run build";
  project.typescript = data.typescript ?? project.typescript ?? false;
  project.environments = data.environments ?? project.environments ?? [];
  await project.save();

  const token = req.cookies.access_token as string | undefined;
  let commit: DeploymentCommit | null = null;
  if (token) {
    const lastCommit = await getLastCommit(
      token,
      project.name,
      req.dbUser.username,
    ).catch(() => null);
    commit = commitFromGithub(lastCommit);
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();
  res.write("Starting redeploy...\n");

  try {
    const result = await executeRedeploy(project, {
      trigger: "redeploy",
      commit,
      branch: project.branch,
      environments: project.environments,
      gitToken: token,
      onData: (chunk) => res.write(chunk),
    });

    if (result.success) {
      res.write(`\nDEPLOY_STATUS:SUCCESS\n`);
      res.write(`PROJECT_ID:${project._id}\n`);
      res.write(`VERSION:${result.version}\n`);
      res.write(`PRODUCTION_URL:${project.production_url}\n`);
    } else {
      res.write(`\nERR: ${result.error ?? "Redeploy failed"}\n`);
      res.write(`\nDEPLOY_STATUS:FAILED\n`);
    }
  } catch (error) {
    res.write(
      `\nERR: ${error instanceof Error ? error.message : "Redeploy failed"}\n`,
    );
    res.write(`\nDEPLOY_STATUS:FAILED\n`);
  } finally {
    res.end();
  }
};

export const deleteProject = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);
    const result = await deleteProjectCompletely(project);

    res.status(200).json({
      success: true,
      message: `Project ${project.name} deleted successfully`,
      data: {
        projectId: project._id,
        projectName: project.name,
        deploymentsDeleted: result.deploymentsDeleted,
      },
    });
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({
      success: false,
      error: "Failed to delete project",
      message: error instanceof Error ? error.message : "Unknown error occurred",
    });
  }
};

async function setProjectPowerState(
  req: AuthRequest,
  res: Response,
  action: "start" | "stop",
) {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);

    if (project.type === "static" || project.type === "react") {
      res.status(400).json({ success: false, message: "Project type not supported" });
      return;
    }

    const pm2Name =
      project.type === "express" || project.type === "nest"
        ? `api.${project.name.toLowerCase()}`
        : project.name.toLowerCase();

    const command =
      action === "stop"
        ? `pm2 stop ${pm2Name}`
        : `cd /var/www/${project.name.toLowerCase()} && (pm2 restart ${pm2Name} || pm2 start ${JSON.stringify(
            project.run_script || "npm run start",
          )} --name ${pm2Name})`;

    const connection = await resolveProjectConnection(project);
    const result = await withConnection(connection, (client) =>
      execRemote(client, command),
    );

    if (result.code !== 0) {
      res.status(500).json({
        error: `Failed to ${action} project`,
        details: result.error || `Exit code ${result.code}`,
      });
      return;
    }

    project.status = action === "start" ? "active" : "stopped";
    await project.save();

    res.status(200).json({
      success: true,
      message: `Project ${action}ed successfully`,
    });
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({
      error: `Failed to ${action} project`,
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
}

export const startProject = (req: AuthRequest, res: Response) =>
  setProjectPowerState(req, res, "start");

export const stopProject = (req: AuthRequest, res: Response) =>
  setProjectPowerState(req, res, "stop");

export const syncProjectEnv = async (req: AuthRequest, res: Response) => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);

    const parsed = SyncEnvSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid environments data" });
    }

    project.environments = parsed.data.environments;
    await project.save();

    const rebuild = parsed.data.rebuild !== false;

    if (!rebuild) {
      return res.json({
        success: true,
        message: "Environment variables saved",
        rebuilding: false,
      });
    }

    // Rebuild in the background so env changes are applied to the running app.
    void executeRedeploy(project, {
      trigger: "env-sync",
      environments: parsed.data.environments,
      branch: project.branch,
    }).catch((error) =>
      console.error(
        `[Env Sync] Redeploy failed for ${project.name}:`,
        error instanceof Error ? error.message : error,
      ),
    );

    return res.json({
      success: true,
      message: "Environment variables saved and rebuild started",
      rebuilding: true,
    });
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({
      error: "Failed to sync environments",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const toggleAutoDeploy = async (req: AuthRequest, res: Response) => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);
    const { auto_deploy, branch } = req.body ?? {};

    if (typeof auto_deploy !== "boolean") {
      return res.status(400).json({ error: "auto_deploy must be a boolean" });
    }

    project.auto_deploy = auto_deploy;
    if (typeof branch === "string" && branch.trim()) {
      project.branch = branch.trim();
    }
    await project.save();

    return res.json({
      success: true,
      auto_deploy: project.auto_deploy,
      branch: project.branch,
      webhook: {
        url: getWebhookUrl(req, String(project._id)),
        secret: project.webhook_secret,
      },
    });
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({
      error: "Failed to update auto-deploy",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export async function streamProjectLogs(
  project: IProject,
  res: Response,
): Promise<void> {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.write('event: connected\ndata: {"status": "connected"}\n\n');

  try {
    const connection = await resolveProjectConnection(project);
    const logFile = `/var/log/devpilot/${project.name.toLowerCase()}.log`;
    const nginxLog = `/var/log/nginx/${new URL(project.production_url).host}.error.log`;

    const result = await withConnection(connection, (client) =>
      execRemote(
        client,
        `(tail -n 100 ${logFile} 2>/dev/null || true; tail -n 50 ${nginxLog} 2>/dev/null || true) | tail -n 150`,
      ),
    );

    const logs = result.output.split("\n").filter((line) => line.trim());
    if (logs.length === 0) {
      res.write(
        `data: ${JSON.stringify({ message: "No logs available yet" })}\n\n`,
      );
    }
    for (const line of logs.slice(-100)) {
      res.write(
        `data: ${JSON.stringify({ message: line, timestamp: new Date().toISOString() })}\n\n`,
      );
    }
    res.write('event: complete\ndata: {"status": "complete"}\n\n');
  } catch (error) {
    res.write(
      `data: ${JSON.stringify({
        error: error instanceof Error ? error.message : "Unknown error",
      })}\n\n`,
    );
  } finally {
    res.end();
  }
}

export const streamDeploymentLogs = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);
    await streamProjectLogs(project, res);
  } catch (error) {
    res.write(
      `data: ${JSON.stringify({
        error: error instanceof Error ? error.message : "Unknown error",
      })}\n\n`,
    );
    res.end();
  }
};

export const streamProjectEvents = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  let project: IProject;
  try {
    project = await findProjectForRequest(req, req.params.project_id);
  } catch (error) {
    res
      .status(error instanceof AppError ? error.statusCode : 500)
      .json({ error: error instanceof Error ? error.message : "Unauthorized" });
    return;
  }

  const projectId = String(project._id);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const snapshot = deploymentEvents.getSnapshot(projectId);
  const initPayload = {
    type: "init",
    projectId,
    deploying: Boolean(project.deploying) || Boolean(snapshot.activeDeployment),
    activeDeployment: snapshot.activeDeployment,
    recentEvents: snapshot.recentEvents,
  };
  res.write(`data: ${JSON.stringify(initPayload)}\n\n`);

  const unsubscribe = deploymentEvents.subscribe(projectId, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  const keepalive = setInterval(() => {
    res.write(": keepalive\n\n");
  }, 20000);

  req.on("close", () => {
    clearInterval(keepalive);
    unsubscribe();
    res.end();
  });
};

export const getProjectMetrics = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const project = await findProjectForRequest(req, req.params.project_id);

    const pm2Name =
      project.type === "express" || project.type === "nest"
        ? `api.${project.name.toLowerCase()}`
        : project.name.toLowerCase();

    const metricsCommand = `pm2 jlist | jq -r '.[] | select(.name == "${pm2Name}") | {name: .name, cpu: .monit.cpu, memory: .monit.memory, uptime: .pm2_env.pm_uptime, status: .pm2_env.STATUS, restarts: .pm2_env.restart_time}' 2>/dev/null || echo '{}'`;

    const connection = await resolveProjectConnection(project);
    const result = await withConnection(connection, (client) =>
      execRemote(client, metricsCommand),
    );

    let metrics: Record<string, unknown> = {};
    try {
      metrics = JSON.parse(result.output) || {};
    } catch {
      metrics = { raw: result.output };
    }

    res.status(200).json({
      success: true,
      metrics: {
        ...metrics,
        serverUptime: process.uptime(),
        checkedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    res.status(error instanceof AppError ? error.statusCode : 500).json({
      error: "Failed to fetch metrics",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};
