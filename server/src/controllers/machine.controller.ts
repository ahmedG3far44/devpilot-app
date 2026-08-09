import { existsSync } from "fs";
import path from "path";
import { Response } from "express";
import { z } from "zod";

import { AuthRequest } from "../types";
import Machine from "../models/Machine";
import { encryptSecret } from "../utils/crypto";
import { getDbUserIdByGithubId } from "../utils/getUser";
import {
  MachineSSHConfig,
  execSSHCommand,
  getMachineSSHConfig,
  testSSHConnection,
  uploadFilesViaSSH,
} from "../utils/ssh";

const DEV_INSTALL_SCRIPT = path.resolve(
  __dirname,
  "..",
  "scripts",
  "install.sh",
);
const PROD_INSTALL_SCRIPT = path.resolve(
  __dirname,
  "..",
  "..",
  "src",
  "scripts",
  "install.sh",
);

export const getInstallScriptPath = (): string => {
  if (existsSync(DEV_INSTALL_SCRIPT)) return DEV_INSTALL_SCRIPT;
  return PROD_INSTALL_SCRIPT;
};

const createMachineSchema = z
  .object({
    name: z.string().min(1, "Name is required").max(60).trim(),
    host: z.string().min(1, "Host is required").trim(),
    ssh_user: z.string().min(1, "SSH user is required").trim(),
    ssh_port: z
      .number()
      .int()
      .min(1)
      .max(65535)
      .optional()
      .default(22),
    auth_method: z.enum(["password", "private_key"]),
    password: z.string().optional(),
    private_key: z.string().optional(),
  })
  .refine(
    (data) => {
      if (data.auth_method === "password") {
        return !!data.password?.trim();
      }
      return !!data.private_key?.trim();
    },
    { message: "Credential is required for the selected auth method" },
  );

const testConnectionSchema = z.object({
  host: z.string().min(1, "Host is required").trim(),
  ssh_user: z.string().min(1, "SSH user is required").trim(),
  ssh_port: z
    .number()
    .int()
    .min(1)
    .max(65535)
    .optional()
    .default(22),
  auth_method: z.enum(["password", "private_key"]),
  credential: z.string().min(1, "Credential is required"),
});

const sanitizeMachine = (machine: {
  toObject: () => Record<string, unknown>;
}) => {
  const obj = machine.toObject();
  delete obj.credential;
  return obj;
};

export const getMachines = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const userId = await getDbUserIdByGithubId(req.user?.id);

    const machines = await Machine.find({
      $or: [{ is_platform: true }, { user: userId }],
    })
      .select("-credential")
      .sort({ is_platform: -1, createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, machines });
  } catch (error) {
    res.status(500).json({
      error: "Failed to fetch machines",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const createMachine = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const parse = createMachineSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ errors: parse.error.flatten() });
      return;
    }
    const data = parse.data;

    const config: MachineSSHConfig = {
      host: data.host,
      ssh_user: data.ssh_user,
      ssh_port: data.ssh_port,
      auth_method: data.auth_method,
      credential:
        data.auth_method === "password"
          ? (data.password ?? "")
          : (data.private_key ?? ""),
    };

    const userId = await getDbUserIdByGithubId(req.user?.id);
    if (!userId) {
      res.status(401).json({ error: "Unauthorized: User not authenticated" });
      return;
    }

    try {
      await testSSHConnection(config);
    } catch (sshError) {
      res.status(400).json({
        error: "SSH connection failed",
        details:
          sshError instanceof Error ? sshError.message : "Unknown error",
      });
      return;
    }

    const machine = await Machine.create({
      user: userId,
      name: data.name,
      host: data.host,
      ssh_user: data.ssh_user,
      ssh_port: data.ssh_port,
      auth_method: data.auth_method,
      credential: encryptSecret(config.credential),
      status: "not_prepared",
    });

    res.status(201).json({ success: true, machine: sanitizeMachine(machine) });
  } catch (error) {
    res.status(500).json({
      error: "Failed to create machine",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const testConnection = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const parse = testConnectionSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({
        error: "Invalid connection data",
        errors: parse.error.flatten(),
      });
      return;
    }
    const data = parse.data;

    await testSSHConnection({
      host: data.host,
      ssh_user: data.ssh_user,
      ssh_port: data.ssh_port,
      auth_method: data.auth_method,
      credential: data.credential,
    });

    res.status(200).json({ success: true, message: "Connection successful" });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: "Connection failed",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export const testMachineConnection = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const userId = await getDbUserIdByGithubId(req.user?.id);
    const { machine_id } = req.params;

    const machine = await Machine.findById(machine_id);
    if (!machine) {
      res.status(404).json({ error: "Machine not found" });
      return;
    }
    if (!machine.is_platform && String(machine.user) !== String(userId)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await testSSHConnection(getMachineSSHConfig(machine));

    res.status(200).json({ success: true, message: "Connection successful" });
  } catch (error) {
    res.status(400).json({
      success: false,
      error: "Connection failed",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

const parseSizeToMb = (value?: string): number | undefined => {
  if (!value) return undefined;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*([KMGTP]?i?B?)?$/i);
  if (!match) return undefined;
  const num = parseFloat(match[1]);
  const unit = (match[2] || "").toUpperCase();
  switch (unit) {
    case "K":
    case "KB":
      return Math.round(num / 1024);
    case "M":
    case "MB":
    case "MIB":
      return Math.round(num);
    case "G":
    case "GB":
    case "GIB":
      return Math.round(num * 1024);
    case "T":
    case "TB":
      return Math.round(num * 1024 * 1024);
    default:
      return undefined;
  }
};

const extractJsonOutput = (text: string): unknown | null => {
  const start = text.lastIndexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
};

export const prepareMachine = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  const userId = await getDbUserIdByGithubId(req.user?.id);
  const { machine_id } = req.params;

  const machine = await Machine.findById(machine_id);
  if (!machine) {
    res.status(404).json({ error: "Machine not found" });
    return;
  }
  if (!machine.is_platform && String(machine.user) !== String(userId)) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  if (machine.is_platform) {
    res.status(400).json({ error: "Platform machine cannot be prepared" });
    return;
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();

  machine.status = "preparing";
  await machine.save();

  const config = getMachineSSHConfig(machine);

  try {
    res.write("> Preparing machine...\n");
    console.log(
      `[prepare] machine=${machine.name} host=${machine.host} preparing...`,
    );

    const installScriptPath = getInstallScriptPath();
    if (!existsSync(installScriptPath)) {
      throw new Error(
        `install.sh not found at ${installScriptPath}. Place it in server/src/scripts/ and retry.`,
      );
    }

    res.write("> Resolving remote home directory...\n");
    const homeResult = await execSSHCommand(config, "echo $HOME");
    if (homeResult.code !== 0 || !homeResult.output.trim()) {
      throw new Error(
        `Failed to resolve remote home directory: ${homeResult.error || homeResult.output || "no output"}`,
      );
    }
    const remoteHome = homeResult.output.trim().split("\n").pop() as string;
    const remoteInstallPath = `${remoteHome}/install.sh`;

    res.write("> Uploading install.sh to the machine...\n");
    console.log(`[prepare] uploading install.sh to ${machine.host}...`);
    await uploadFilesViaSSH(config, [
      { localPath: installScriptPath, remotePath: remoteInstallPath },
    ]);

    res.write("> Making install.sh executable...\n");
    console.log(`[prepare] chmod +x install.sh on ${machine.host}...`);
    const chmodResult = await execSSHCommand(
      config,
      `sudo chmod +x "${remoteInstallPath}"`,
      (chunk) => {
        console.log(`[install] ${chunk.trimEnd()}`);
        res.write(chunk);
      },
    );
    if (chmodResult.code !== 0) {
      throw new Error(
        `chmod failed (exit ${chmodResult.code}): ${chmodResult.error || chmodResult.output}`,
      );
    }

    res.write("> Running install.sh on the machine...\n");
    console.log(`[prepare] running install.sh on ${machine.host}...`);
    const installResult = await execSSHCommand(
      config,
      `cd "${remoteHome}" && ./install.sh`,
      (chunk) => {
        console.log(`[install] ${chunk.trimEnd()}`);
        res.write(chunk);
      },
    );
    console.log(
      `[prepare] install.sh finished -> exit=${installResult.code} error=${JSON.stringify(installResult.error)}`,
    );

    if (installResult.code !== 0) {
      machine.status = "failed";
      await machine.save();
      res.write("\nINSTALL_STATUS:FAILED\n");
      res.end();
      return;
    }

    res.write("\n> Reading machine info...\n");
    const infoResult = await execSSHCommand(
      config,
      `cat "$HOME/machine-info.json" 2>/dev/null || echo '{}'`,
    );
    console.log(
      `[prepare] machine-info read -> exit=${infoResult.code} output=${JSON.stringify(infoResult.output)}`,
    );

    const info =
      (extractJsonOutput(infoResult.output) as Record<string, any>) ??
      (extractJsonOutput(installResult.output) as Record<string, any>) ??
      {};

    const resources = {
      cpus: info.cpu?.cores,
      ram_mb: parseSizeToMb(info.ram?.total),
      storage_mb: parseSizeToMb(info.storage?.total),
      info: {
        ...info,
        checkedAt: new Date().toISOString(),
      },
    };

    machine.status = "ready";
    machine.resources = resources;
    await machine.save();
    console.log(
      `[prepare] machine ${machine.name} is READY, resources=`,
      resources,
    );

    res.write("\nINSTALL_STATUS:SUCCESS\n");
    res.end();
  } catch (error) {
    console.error(`[prepare] FAILED for machine ${machine.name}:`, error);
    machine.status = "failed";
    await machine.save().catch(() => {});
    res.write(
      `\nERR: ${error instanceof Error ? error.message : "Unknown error"}\n`,
    );
    res.write("INSTALL_STATUS:FAILED\n");
    res.end();
  }
};

export const deleteMachine = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const userId = await getDbUserIdByGithubId(req.user?.id);
    const { machine_id } = req.params;

    const machine = await Machine.findById(machine_id);
    if (!machine) {
      res.status(404).json({ error: "Machine not found" });
      return;
    }
    if (machine.is_platform) {
      res.status(400).json({ error: "Platform machine cannot be deleted" });
      return;
    }
    if (String(machine.user) !== String(userId)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }

    await Machine.findByIdAndDelete(machine_id);

    res.status(200).json({ success: true, message: "Machine deleted" });
  } catch (error) {
    res.status(500).json({
      error: "Failed to delete machine",
      details: error instanceof Error ? error.message : "Unknown error",
    });
  }
};
