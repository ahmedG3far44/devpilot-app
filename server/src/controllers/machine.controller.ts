import { Response } from "express";
import mongoose from "mongoose";
import { z } from "zod";

import { AuthRequest } from "../types";
import DefaultMachine from "../models/DefaultMachine";
import Machine, { IMachine } from "../models/Machine";
import Project from "../models/Project";
import { decryptSecret, encryptSecret, maskSecret } from "../utils/crypto";
import {
  execRemote,
  openConnection,
  resolveMachineConnection,
  runScriptRemote,
  waitForReady,
} from "../utils/ssh";
import { buildPrepareScript, parseSpecsOutput } from "../utils/prepareScript";

const machineSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  host: z.string().trim().min(1, "Host is required"),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  username: z.string().trim().min(1, "Username is required"),
  authType: z.enum(["password", "privateKey"]),
  password: z.string().optional(),
  privateKey: z.string().optional(),
  scriptsPath: z.string().trim().optional(),
});

const updateMachineSchema = z.object({
  name: z.string().trim().min(1).optional(),
  host: z.string().trim().min(1).optional(),
  port: z.coerce.number().int().min(1).max(65535).optional(),
  username: z.string().trim().min(1).optional(),
  authType: z.enum(["password", "privateKey"]).optional(),
  scriptsPath: z.string().trim().optional(),
  password: z.string().optional(),
  privateKey: z.string().optional(),
});

export function serializeMachine(machine: IMachine, includeSecrets = false) {
  const password = decryptSecret(machine.password_enc);
  const privateKey = decryptSecret(machine.private_key_enc);
  return {
    _id: machine._id,
    name: machine.name,
    host: machine.host,
    port: machine.port,
    username: machine.username,
    authType: machine.authType,
    scripts_path: machine.scripts_path,
    status: machine.status,
    specs: machine.specs,
    installed_tools: machine.installed_tools,
    last_error: machine.last_error,
    prepared_at: machine.prepared_at,
    owner_username: machine.owner_username,
    createdAt: machine.createdAt,
    updatedAt: machine.updatedAt,
    hasPassword: !!machine.password_enc,
    hasPrivateKey: !!machine.private_key_enc,
    ...(includeSecrets
      ? {
          password: password || undefined,
          privateKey: privateKey || undefined,
          password_masked: maskSecret(password),
          privateKey_masked: maskSecret(privateKey),
        }
      : {}),
  };
}

export const listMachines = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const [machines, defaultMachine] = await Promise.all([
    Machine.find({ owner: req.dbUser._id }).sort({ createdAt: -1 }),
    DefaultMachine.findOne({ key: "default" }),
  ]);

  res.status(200).json({
    success: true,
    data: machines.map((machine) => serializeMachine(machine)),
    defaultMachine: defaultMachine
      ? {
          configured: true,
          name: defaultMachine.name,
          host: defaultMachine.host,
          port: defaultMachine.port,
          username: defaultMachine.username,
          authType: defaultMachine.authType,
        }
      : { configured: false },
  });
};

export const createMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const parsed = machineSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid machine data", details: parsed.error.flatten() });
  }
  const data = parsed.data;

  if (data.authType === "password" && !data.password) {
    return res.status(400).json({ error: "Password is required" });
  }
  if (data.authType === "privateKey" && !data.privateKey) {
    return res.status(400).json({ error: "Private key is required" });
  }

  try {
    const machine = await Machine.create({
      name: data.name,
      host: data.host,
      port: data.port ?? 22,
      username: data.username,
      authType: data.authType,
      password_enc: data.password ? encryptSecret(data.password) : "",
      private_key_enc: data.privateKey ? encryptSecret(data.privateKey) : "",
      scripts_path: data.scriptsPath || "/opt/devpilot/scripts",
      status: "pending",
      owner: req.dbUser._id,
      owner_username: req.dbUser.username,
    });

    res.status(201).json({ success: true, data: serializeMachine(machine) });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      return res.status(409).json({ error: "You already have a machine with this name" });
    }
    throw error;
  }
};

export const prepareMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const { machine_id } = req.params;
  if (!mongoose.isValidObjectId(machine_id)) {
    return res.status(400).json({ error: "Invalid machine id" });
  }

  const machine = await Machine.findOne({
    _id: machine_id,
    owner: req.dbUser._id,
  });
  if (!machine) {
    return res.status(404).json({ error: "Machine not found" });
  }

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Transfer-Encoding", "chunked");
  res.setHeader("X-Accel-Buffering", "no");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();

  machine.status = "preparing";
  machine.last_error = undefined;
  await machine.save();

  res.write(`Connecting to ${machine.username}@${machine.host}:${machine.port}...\n`);

  const sudoPassword =
    machine.authType === "password" ? decryptSecret(machine.password_enc) : "";

  let client;
  try {
    const connection = await resolveMachineConnection(machine, false);
    client = openConnection(connection);
    await waitForReady(client);

    const script = buildPrepareScript({
      scriptsPath: machine.scripts_path,
      sudoPassword,
    });

    const result = await runScriptRemote(client, script, (chunk) =>
      res.write(chunk),
    );

    if (result.code !== 0) {
      const errorText =
        result.error.slice(-2000) || `Prepare exited with code ${result.code}`;
      machine.status = "failed";
      machine.last_error = errorText;
      await machine.save();
      res.write(`\nMACHINE_STATUS:failed\n`);
      res.end();
      return;
    }

    const specs = parseSpecsOutput(result.output);
    machine.status = "ready";
    machine.prepared_at = new Date();
    if (specs) {
      machine.specs = {
        cpu_cores: Number(specs.cpu_cores) || undefined,
        ram_mb: Number(specs.ram_mb) || undefined,
        storage_gb: Number(specs.storage_gb) || undefined,
        os: typeof specs.os === "string" ? specs.os : undefined,
        arch: typeof specs.arch === "string" ? specs.arch : undefined,
        hostname: typeof specs.hostname === "string" ? specs.hostname : undefined,
        node_version: typeof specs.node_version === "string" ? specs.node_version : undefined,
        npm_version: typeof specs.npm_version === "string" ? specs.npm_version : undefined,
        nginx_version: typeof specs.nginx_version === "string" ? specs.nginx_version : undefined,
        git_version: typeof specs.git_version === "string" ? specs.git_version : undefined,
        pm2_version: typeof specs.pm2_version === "string" ? specs.pm2_version : undefined,
        tools: Array.isArray(specs.tools) ? (specs.tools as string[]) : [],
      };
      machine.installed_tools = machine.specs.tools ?? [];
    }
    await machine.save();

    res.write(`\nMACHINE_STATUS:ready\n`);
    res.write(`MACHINE_SPECS:${JSON.stringify(machine.specs ?? {})}\n`);
    res.end();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Prepare failed";
    machine.status = "failed";
    machine.last_error = message;
    await machine.save();
    res.write(`\nERROR: ${message}\n`);
    res.write(`MACHINE_STATUS:failed\n`);
    res.end();
  } finally {
    client?.end();
  }
};

export const testMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const { machine_id } = req.params;
  const machine = await Machine.findOne({
    _id: machine_id,
    owner: req.dbUser._id,
  });
  if (!machine) {
    return res.status(404).json({ error: "Machine not found" });
  }

  const startedAt = Date.now();
  try {
    const connection = await resolveMachineConnection(machine, false);
    const result = await (async () => {
      const client = openConnection(connection);
      try {
        await waitForReady(client);
        return await execRemote(client, "echo DEVPILOT_OK && uname -a");
      } finally {
        client.end();
      }
    })();

    if (!result.output.includes("DEVPILOT_OK")) {
      return res.status(502).json({ success: false, error: result.error || "Unexpected SSH response" });
    }

    res.json({
      success: true,
      latency_ms: Date.now() - startedAt,
      output: result.output.trim().split("\n").slice(-1)[0],
    });
  } catch (error) {
    res.status(502).json({
      success: false,
      error: error instanceof Error ? error.message : "SSH connection failed",
    });
  }
};

export const updateMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const { machine_id } = req.params;
  const parsed = updateMachineSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid payload" });
  }

  const machine = await Machine.findOne({
    _id: machine_id,
    owner: req.dbUser._id,
  });
  if (!machine) {
    return res.status(404).json({ error: "Machine not found" });
  }

  const data = parsed.data;

  if (data.password && data.privateKey) {
    return res.status(400).json({
      error: "Provide either a password or a private key, not both",
    });
  }
  if (data.authType === "password" && data.privateKey) {
    return res
      .status(400)
      .json({ error: "authType is password but a private key was provided" });
  }
  if (data.authType === "privateKey" && data.password) {
    return res
      .status(400)
      .json({ error: "authType is privateKey but a password was provided" });
  }

  const nextAuthType =
    data.authType ??
    (data.password ? "password" : data.privateKey ? "privateKey" : machine.authType);

  const willHaveCredential =
    nextAuthType === "password"
      ? Boolean(data.password || machine.password_enc)
      : Boolean(data.privateKey || machine.private_key_enc);

  if (!willHaveCredential) {
    return res.status(400).json({
      error: `A ${
        nextAuthType === "password" ? "password" : "private key"
      } is required when using ${nextAuthType} authentication`,
    });
  }

  if (data.name) machine.name = data.name;
  if (data.host) machine.host = data.host;
  if (data.port) machine.port = data.port;
  if (data.username) machine.username = data.username;
  if (data.scriptsPath) machine.scripts_path = data.scriptsPath;

  machine.authType = nextAuthType;
  if (nextAuthType === "password") {
    machine.password_enc = data.password
      ? encryptSecret(data.password)
      : machine.password_enc;
    machine.private_key_enc = "";
  } else {
    machine.private_key_enc = data.privateKey
      ? encryptSecret(data.privateKey)
      : machine.private_key_enc;
    machine.password_enc = "";
  }

  await machine.save();

  res.json({ success: true, data: serializeMachine(machine) });
};

export const deleteMachine = async (req: AuthRequest, res: Response) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  const { machine_id } = req.params;

  const machine = await Machine.findOne({
    _id: machine_id,
    owner: req.dbUser._id,
  });
  if (!machine) {
    return res.status(404).json({ error: "Machine not found" });
  }

  const projectCount = await Project.countDocuments({ machine: machine._id });
  if (projectCount > 0) {
    return res.status(409).json({
      error: `This machine is used by ${projectCount} project(s). Move or delete them first.`,
    });
  }

  await Machine.deleteOne({ _id: machine._id });
  res.json({ success: true, message: "Machine deleted" });
};
