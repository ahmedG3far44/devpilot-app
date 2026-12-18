import env from "../config/env";
import Deployment from "../models/Deployment";
import Project, { IProject, IProjectStats } from "../models/Project";
import { buildSyncScriptsScript } from "../utils/prepareScript";
import {
  buildRemoteEnvPrefix,
  execRemote,
  projectHost,
  resolveProjectConnection,
  runScriptRemote,
  shellQuote,
  withConnection,
} from "../utils/ssh";

export async function deleteProjectCompletely(
  project: IProject,
): Promise<{ deploymentsDeleted: number }> {
  try {
    const connection = await resolveProjectConnection(project);
    const domain = env.DOMAIN || "stacktest.space";
    const envPrefix = buildRemoteEnvPrefix(connection);
    await withConnection(connection, async (client) => {
      await runScriptRemote(
        client,
        buildSyncScriptsScript({
          scriptsPath: connection.scriptsPath,
          sudoPassword: connection.password,
        }),
      );
      await execRemote(
        client,
        `cd ${shellQuote(connection.scriptsPath)} && ${envPrefix}bash ./clean.sh ${shellQuote(project.name)} ${shellQuote(project.type)} ${shellQuote(domain)}`,
      );
    });
  } catch (error) {
    console.warn(
      `[Delete Project] Remote cleanup failed for ${project.name}:`,
      error instanceof Error ? error.message : error,
    );
  }

  const deleted = await Deployment.deleteMany({
    $or: [
      { project: project._id },
      { project_name: project.name, username: project.username },
    ],
  });
  await Project.findByIdAndDelete(project._id);

  return { deploymentsDeleted: deleted.deletedCount ?? 0 };
}

export interface LiveProjectStats {
  requests: number;
  bytes: number;
  size_bytes: number;
}

/**
 * Reads per-site nginx access logs and the deployed file size on the project's
 * machine. Both deploy scripts and the prepare script configure one access log
 * per site at /var/log/nginx/<domain>.access.log.
 */
export async function collectProjectStats(
  project: IProject,
): Promise<LiveProjectStats | null> {
  const host = projectHost(project.production_url);
  if (!host) return null;

  const safeName = project.name.toLowerCase().replace(/[^a-z0-9._-]/g, "");
  const safeHost = host.toLowerCase().replace(/[^a-z0-9._-]/g, "");
  const accessLog = `/var/log/nginx/${safeHost}.access.log`;

  const command = [
    `du -sk /var/www/${safeName} 2>/dev/null | cut -f1 || echo 0`,
    `awk '{requests++; bytes+=$10} END {print requests+0, bytes+0}' ${accessLog} 2>/dev/null || echo "0 0"`,
  ].join("; ");

  try {
    const connection = await resolveProjectConnection(project);
    const result = await withConnection(connection, (client) =>
      execRemote(client, command),
    );
    if (result.code !== 0) return null;

    const lines = result.output
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const sizeKb = Number(lines[0] ?? 0) || 0;
    const [requestsRaw, bytesRaw] = (lines[1] ?? "0 0").split(/\s+/);

    return {
      requests: Number(requestsRaw) || 0,
      bytes: Number(bytesRaw) || 0,
      size_bytes: sizeKb * 1024,
    };
  } catch {
    return null;
  }
}

export async function refreshProjectStats(
  project: IProject,
): Promise<IProjectStats> {
  const live = await collectProjectStats(project);
  const stats: IProjectStats = live
    ? { ...live, updated_at: new Date() }
    : { ...(project.stats ?? {}), updated_at: new Date() };

  await Project.updateOne({ _id: project._id }, { $set: { stats } });
  return stats;
}
