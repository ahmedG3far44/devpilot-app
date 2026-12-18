import dns from "dns";
import net from "net";
import { Client, ConnectConfig } from "ssh2";

import { decryptSecret } from "./crypto";
import DefaultMachine from "../models/DefaultMachine";
import Machine, { IMachine } from "../models/Machine";
import { IProject } from "../models/Project";

export interface ResolvedConnection {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  scriptsPath: string;
  machineId?: string;
  machineName?: string;
}

export interface CommandResult {
  code: number;
  signal: string;
  output: string;
  error: string;
}

const DEFAULT_SCRIPTS_PATH = "/opt/devpilot/scripts";

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function normalizePrivateKey(key: string): string {
  return `${key.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim()}\n`;
}

export async function resolveHostIpv4(host: string): Promise<string> {
  const trimmed = host.trim();
  if (net.isIPv4(trimmed)) return trimmed;
  try {
    const result = await dns.promises.lookup(trimmed, { family: 4 });
    return result.address || trimmed;
  } catch {
    return trimmed;
  }
}

export function buildRemoteEnvPrefix(
  connection: ResolvedConnection,
  extraEnv: Record<string, string | undefined> = {},
): string {
  const pairs: string[] = [];

  if (connection.password) {
    const sudoPassB64 = Buffer.from(connection.password, "utf8").toString(
      "base64",
    );
    pairs.push(`DEVPILOT_SUDO_PASS_B64=${shellQuote(sudoPassB64)}`);
  }

  for (const [key, value] of Object.entries(extraEnv)) {
    if (value !== undefined && value !== "") {
      pairs.push(`${key}=${shellQuote(value)}`);
    }
  }

  return pairs.length > 0 ? `${pairs.join(" ")} ` : "";
}

function credentialsFor(
  label: string,
  authType: IMachine["authType"],
  passwordEnc?: string,
  privateKeyEnc?: string,
): { password?: string; privateKey?: string } {
  if (authType === "password") {
    const password = decryptSecret(passwordEnc);
    if (!password) {
      throw new Error(
        `"${label}" is set to password authentication but no password is stored. Update its credentials.`,
      );
    }
    return { password };
  }

  const privateKey = decryptSecret(privateKeyEnc);
  if (!privateKey) {
    throw new Error(
      `"${label}" is set to private-key authentication but no private key is stored. Update its credentials.`,
    );
  }
  return { privateKey: normalizePrivateKey(privateKey) };
}

export async function resolveMachineConnection(
  machine: IMachine,
  requireReady = true,
): Promise<ResolvedConnection> {
  if (requireReady && machine.status !== "ready") {
    throw new Error(
      `Machine "${machine.name}" is not ready (status: ${machine.status}). Run Prepare first.`,
    );
  }

  const credentials = credentialsFor(
    machine.name,
    machine.authType,
    machine.password_enc,
    machine.private_key_enc,
  );

  return {
    host: machine.host,
    port: machine.port,
    username: machine.username,
    ...credentials,
    scriptsPath: machine.scripts_path || DEFAULT_SCRIPTS_PATH,
    machineId: String(machine._id),
    machineName: machine.name,
  };
}

export async function resolveDefaultConnection(): Promise<ResolvedConnection> {
  const machine = await DefaultMachine.findOne({ key: "default" });

  if (!machine) {
    throw new Error(
      "No default deployment machine is configured. An admin must add it in Admin → Machines.",
    );
  }

  const credentials = credentialsFor(
    machine.name,
    machine.authType,
    machine.password_enc,
    machine.private_key_enc,
  );

  return {
    host: machine.host,
    port: machine.port,
    username: machine.username,
    ...credentials,
    scriptsPath: machine.scripts_path || DEFAULT_SCRIPTS_PATH,
    machineId: String(machine._id),
    machineName: machine.name,
  };
}

export async function resolveProjectConnection(
  project: IProject,
): Promise<ResolvedConnection> {
  if (project.machine) {
    const machine = await Machine.findById(project.machine);
    if (!machine) {
      throw new Error("The machine assigned to this project no longer exists");
    }
    return resolveMachineConnection(machine);
  }
  return resolveDefaultConnection();
}

export function openConnection(connection: ResolvedConnection): Client {
  const config: ConnectConfig = {
    host: connection.host,
    port: connection.port,
    username: connection.username,
    password: connection.password,
    privateKey: connection.privateKey,
    tryKeyboard: Boolean(connection.password),
    readyTimeout: 30000,
    keepaliveInterval: 15000,
    keepaliveCountMax: 10,
  };

  const client = new Client();

  if (connection.password) {
    client.on(
      "keyboard-interactive",
      (_name, _instructions, _lang, prompts, finish) => {
        finish(prompts.map(() => connection.password ?? ""));
      },
    );
  }

  client.connect(config);
  return client;
}

export function waitForReady(client: Client, timeoutMs = 30000): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      client.off("ready", onReady);
      client.off("error", onError);
      client.off("close", onClose);
    };

    const onReady = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onClose = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error("SSH connection closed before authentication completed"),
      );
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      client.end();
      reject(new Error("SSH connection timeout"));
    }, timeoutMs);

    client.once("ready", onReady);
    client.once("error", onError);
    client.once("close", onClose);
  });
}

export function execRemote(
  client: Client,
  command: string,
  onData?: (chunk: string) => void,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    client.exec(command, (err, stream) => {
      if (err) {
        reject(err);
        return;
      }

      let output = "";
      let errorOutput = "";

      stream.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        onData?.(text);
      });
      stream.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        errorOutput += text;
        onData?.(text);
      });
      stream.on("close", (code: number, signal: string) => {
        resolve({ code: code ?? 0, signal: signal || "", output, error: errorOutput });
      });
      stream.on("error", (streamErr: Error) => reject(streamErr));
    });
  });
}

export function runScriptRemote(
  client: Client,
  script: string,
  onData?: (chunk: string) => void,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    client.exec("bash -s", (err, stream) => {
      if (err) {
        reject(err);
        return;
      }

      let output = "";
      let errorOutput = "";

      stream.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        onData?.(text);
      });
      stream.stderr.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        errorOutput += text;
        onData?.(text);
      });
      stream.on("close", (code: number, signal: string) => {
        resolve({ code: code ?? 0, signal: signal || "", output, error: errorOutput });
      });
      stream.on("error", (streamErr: Error) => reject(streamErr));

      stream.end(script.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
    });
  });
}

export async function withConnection<T>(
  connection: ResolvedConnection,
  handler: (client: Client) => Promise<T>,
): Promise<T> {
  const client = openConnection(connection);
  try {
    await waitForReady(client);
    return await handler(client);
  } finally {
    client.end();
  }
}

export function projectHost(productionUrl?: string): string {
  if (!productionUrl) return "";
  try {
    return new URL(productionUrl).host;
  } catch {
    return productionUrl.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  }
}
