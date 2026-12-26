import env from "../config/env";
import Deployment, {
  DeploymentTrigger,
  IDeployment,
} from "../models/Deployment";
import Project, { IEnvironment, IProject } from "../models/Project";
import { nextVersionForCommit, bumpVersion } from "../utils/versioning";
import { buildSyncScriptsScript } from "../utils/prepareScript";
import { deploymentEvents } from "./deploymentEvents.service";
import {
  buildRemoteEnvPrefix,
  execRemote,
  openConnection,
  resolveProjectConnection,
  runScriptRemote,
  shellQuote,
  waitForReady,
} from "../utils/ssh";

export interface DeploymentCommit {
  sha: string;
  message: string;
  author: {
    name: string;
    email: string;
    date: string;
    avatar_url: string;
  };
}

export interface ExecuteRedeployOptions {
  trigger: DeploymentTrigger;
  commit?: DeploymentCommit | null;
  environments?: IEnvironment[];
  branch?: string;
  gitToken?: string;
  onData?: (chunk: string) => void;
}

export interface ExecuteRedeployResult {
  success: boolean;
  version: string;
  deploymentId: string;
  logs: string;
  exitCode: number;
  error?: string;
}

const MAX_STORED_LOGS = 64 * 1024;

export function readDeploymentPort(output: string): number {
  const match = /^DEPLOY_PORT:([0-9]+)$/.exec(output.trim().split(/\r?\n/).slice(-1)[0]);
  const port = Number(match?.[1]);
  if (!Number.isInteger(port) || port < 4000 || port > 65535) {
    throw new Error("The deployment script did not report a valid server port.");
  }
  return port;
}

export function buildEnvString(
  environments: IEnvironment[],
  version: string,
): string {
  const lines = environments.map((item) => `${item.key}=${item.value}`);
  lines.push(`DEPLOY_VERSION=${version}`);
  return lines.join("\n");
}

export function fallbackCommit(message: string, username?: string): DeploymentCommit {
  return {
    sha: "",
    message,
    author: {
      name: username || "ProdPilot",
      email: "prodpilot@localhost",
      date: new Date().toISOString(),
      avatar_url: "",
    },
  };
}

function buildRedeployCommand(
  project: IProject,
  scriptsPath: string,
  options: ExecuteRedeployOptions,
  version: string,
  startOnly = false,
): string {
  const environments = options.environments ?? project.environments ?? [];
  const envB64 = Buffer.from(
    buildEnvString(environments, version),
    "utf8",
  ).toString("base64");

  return [
    `bash ${shellQuote(`${scriptsPath}/redeploy.sh`)}`,
    ...(startOnly ? ["--start_only"] : []),
    `--project ${shellQuote(project.name.toLowerCase().trim())}`,
    `--type ${shellQuote(project.type)}`,
    `--branch ${shellQuote(options.branch ?? project.branch ?? "main")}`,
    `--package_manager ${shellQuote(project.package_manager ?? "npm")}`,
    `--sub_dir ${shellQuote(project.main_dir ?? "./")}`,
    `--run_script ${shellQuote(project.run_script ?? "npm run start")}`,
    `--build_script ${shellQuote(project.build_script ?? "npm run build")}`,
    `--typescript ${shellQuote(String(project.typescript ?? false))}`,
    `--port ${shellQuote(String(project.port ?? ""))}`,
    ...(startOnly ? [] : [`--env ${shellQuote(envB64)}`]),
    `--domain ${shellQuote(env.DOMAIN || "stacktest.space")}`,
  ].join(" ");
}

export function buildProjectStartCommand(project: IProject, scriptsPath: string): string {
  return buildRedeployCommand(project, scriptsPath, { trigger: "manual" }, project.version ?? "", true);
}

/**
 * Runs a redeploy for an already deployed project and records the result as a
 * new deployment version. Used by the redeploy endpoint, GitHub webhooks and
 * environment syncs so every path shares the same versioning + env behaviour.
 */
export async function executeRedeploy(
  project: IProject,
  options: ExecuteRedeployOptions,
): Promise<ExecuteRedeployResult> {
  const locked = await Project.findOneAndUpdate(
    { _id: project._id, deploying: { $ne: true } },
    { $set: { deploying: true } },
    { new: true },
  );

  if (!locked) {
    throw new Error("A deployment is already in progress for this project");
  }
  project = locked;

  const commit =
    options.commit ??
    fallbackCommit(
      options.trigger === "env-sync"
        ? "Environment variables updated"
        : "Manual redeploy",
      project.username,
    );

  const isNewCommit =
    !!commit.sha &&
    !!project.last_commit_sha &&
    commit.sha !== project.last_commit_sha;

  const version =
    options.trigger === "env-sync" || !isNewCommit
      ? bumpVersion(project.version, "patch")
      : nextVersionForCommit(project.version, commit.message).version;

  const deployment = await Deployment.create({
    project: project._id,
    project_name: project.name,
    version,
    status: "pending",
    trigger: options.trigger,
    branch: options.branch ?? project.branch ?? "main",
    username: project.username,
    commit_sha: commit.sha || undefined,
    last_commit: {
      sha: commit.sha || "unknown",
      message: commit.message,
      commit_date: new Date(commit.author.date),
      author: commit.author,
    },
  });

  const projectId = String(project._id);
  const deploymentId = String(deployment._id);
  const branchName = options.branch ?? project.branch ?? "main";

  deploymentEvents.emitDeployStarted(projectId, {
    deploymentId,
    trigger: options.trigger,
    version,
    branch: branchName,
    commit: {
      sha: commit.sha || undefined,
      message: commit.message,
      author: commit.author,
    },
  });

  const startedAt = Date.now();
  let logs = "";
  const appendLog = (chunk: string) => {
    logs += chunk;
    if (logs.length > MAX_STORED_LOGS) {
      logs = logs.slice(-MAX_STORED_LOGS);
    }
    deploymentEvents.emitDeployLog(projectId, deploymentId, chunk);
    options.onData?.(chunk);
  };

  let exitCode = 0;
  let failure: string | undefined;

  let client: ReturnType<typeof openConnection> | undefined;
  try {
    const connection = await resolveProjectConnection(project);
    const command = buildRedeployCommand(
      project,
      connection.scriptsPath,
      options,
      version,
    );

    const targetLabel = connection.machineName || connection.host;
    appendLog(
      `> Connecting to ${targetLabel} (${connection.username}@${connection.host}:${connection.port}) for ${project.name} (${triggerLabel(options.trigger)})\n`,
    );

    client = openConnection(connection);
    await waitForReady(client);

    const syncScript = buildSyncScriptsScript({
      scriptsPath: connection.scriptsPath,
      sudoPassword: connection.password,
    });
    const syncResult = await runScriptRemote(client, syncScript);
    if (syncResult.code !== 0) {
      throw new Error(
        `Failed to sync deployment scripts on ${targetLabel}: ${
          syncResult.error.trim() || syncResult.output.trim() || `exit ${syncResult.code}`
        }`,
      );
    }

    const envPrefix = buildRemoteEnvPrefix(connection, {
      DEVPILOT_GIT_TOKEN_B64: options.gitToken
        ? Buffer.from(options.gitToken, "utf8").toString("base64")
        : undefined,
    });

    const result = await execRemote(client, `${envPrefix}${command}`, appendLog);
    exitCode = result.code;
    if (result.code !== 0) {
      failure = result.error.slice(-1000) || `Command exited with ${result.code}`;
    } else if (project.type !== "static" && project.type !== "react") {
      project.port = readDeploymentPort(result.output);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : "Unknown deployment error";
    appendLog(`\n> ERROR: ${failure}\n`);
  } finally {
    client?.end();
  }

  const duration = Date.now() - startedAt;
  const success = exitCode === 0 && !failure;

  await Deployment.updateOne(
    { _id: deployment._id },
    {
      status: success ? "success" : "failed",
      duration_ms: duration,
      logs,
      error: failure,
    },
  );

  if (success) {
    project.version = version;
    project.status = "active";
    project.last_commit_sha = commit.sha || project.last_commit_sha;
    project.last_deployed_at = new Date();
    if (options.environments) {
      project.environments = options.environments;
    }
    if (options.branch) {
      project.branch = options.branch;
    }
  } else {
    project.status = "failed";
  }
  project.deploying = false;
  await project.save();

  deploymentEvents.emitDeployFinished(projectId, {
    deploymentId,
    trigger: options.trigger,
    version,
    status: success ? "success" : "failed",
    duration_ms: duration,
    error: failure,
    production_url: project.production_url,
  });

  return {
    success,
    version,
    deploymentId: String(deployment._id),
    logs,
    exitCode,
    error: failure,
  };
}

function triggerLabel(trigger: DeploymentTrigger): string {
  switch (trigger) {
    case "webhook":
      return "GitHub webhook";
    case "env-sync":
      return "environment sync";
    case "redeploy":
      return "manual redeploy";
    default:
      return "deployment";
  }
}

export async function findLatestDeployment(
  projectId: string,
): Promise<IDeployment | null> {
  return Deployment.findOne({ project: projectId }).sort({ createdAt: -1 });
}
