import { readFileSync, existsSync } from "fs";
import path from "path";
import { Client, ConnectConfig } from "ssh2";

import env from "../config/env";
import type { IMachine } from "../models/Machine";
import { decryptSecret } from "./crypto";

export interface MachineSSHConfig {
  host: string;
  ssh_user: string;
  ssh_port: number;
  auth_method: "password" | "private_key";
  credential: string;
}

export interface SSHExecResult {
  code: number;
  signal: string;
  output: string;
  error: string;
}

export interface SFTPFile {
  localPath: string;
  remotePath: string;
}

const getPlatformKeyContent = (): string => {
  if (!env.EC2_SSH_KEY) return "";
  try {
    return readFileSync(env.EC2_SSH_KEY, "utf8");
  } catch {
    return "";
  }
};

export const getPlatformSSHConfig = (): MachineSSHConfig => ({
  host: env.EC2_HOST_IP || "",
  ssh_user: env.EC2_USER || "",
  ssh_port: Number(env.EC2_SSH_PORT) || 22,
  auth_method: "private_key",
  credential: getPlatformKeyContent(),
});

export const getMachineSSHConfig = (
  machine?: IMachine | null,
): MachineSSHConfig => {
  if (!machine || machine.is_platform) {
    return getPlatformSSHConfig();
  }
  return {
    host: machine.host,
    ssh_user: machine.ssh_user,
    ssh_port: machine.ssh_port,
    auth_method: machine.auth_method,
    credential: machine.credential ? decryptSecret(machine.credential) : "",
  };
};

export const getMachineScriptsPath = (machine?: IMachine | null): string => {
  if (!machine || machine.is_platform) {
    return env.DEPLOY_SCRIPT_PATH || "/home/devpilot/scripts";
  }
  return "~/devpilot/scripts";
};

export const getSSHConnectOptions = (
  config: MachineSSHConfig,
): ConnectConfig => {
  const options: ConnectConfig = {
    host: config.host,
    username: config.ssh_user,
    port: config.ssh_port,
    tryKeyboard: false,
    readyTimeout: 30000,
  };
  if (config.auth_method === "password") {
    options.password = config.credential;
  } else {
    options.privateKey = config.credential;
  }
  return options;
};

export const execSSHCommand = (
  config: MachineSSHConfig,
  command: string,
  onData?: (chunk: string) => void,
): Promise<SSHExecResult> => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    let output = "";
    let errorOutput = "";

    const cleanup = () => {
      conn.removeAllListeners();
      conn.end();
    };

    conn.on("ready", () => {
      conn.exec(command, (err, stream) => {
        if (err) {
          cleanup();
          return reject(new Error(`SSH execution error: ${err.message}`));
        }

        stream.on("data", (chunk: Buffer) => {
          const data = chunk.toString();
          output += data;
          onData?.(data);
        });

        stream.stderr.on("data", (chunk: Buffer) => {
          const data = chunk.toString();
          errorOutput += data;
          onData?.(`[stderr] ${data}`);
        });

        stream.on("close", (code: number, signal: string) => {
          cleanup();
          resolve({ code, signal, output, error: errorOutput });
        });

        stream.on("error", (streamErr: Error) => {
          cleanup();
          reject(new Error(`Stream error: ${streamErr.message}`));
        });
      });
    });

    conn.on("error", (connErr: Error) => {
      cleanup();
      reject(new Error(`SSH connection error: ${connErr.message}`));
    });

    conn.on("timeout", () => {
      cleanup();
      reject(new Error("SSH connection timeout"));
    });

    conn.connect(getSSHConnectOptions(config));
  });
};

export const testSSHConnection = async (
  config: MachineSSHConfig,
): Promise<void> => {
  const result = await execSSHCommand(
    config,
    "echo devpilot-connection-ok && uname -s",
  );
  if (result.code !== 0) {
    throw new Error(
      `Connection failed (exit ${result.code}): ${result.error || result.output || "unknown error"}`,
    );
  }
};

export const uploadFilesViaSSH = (
  config: MachineSSHConfig,
  files: SFTPFile[],
): Promise<void> => {
  return new Promise((resolve, reject) => {
    const conn = new Client();
    const pending = [...files];

    const writeNext = () => {
      if (pending.length === 0) {
        conn.end();
        return resolve();
      }
      const file = pending.shift()!;
      const remoteDir = path.posix.dirname(file.remotePath);

      conn.exec(`mkdir -p "${remoteDir}"`, (execErr, stream) => {
        if (execErr) {
          conn.end();
          return reject(new Error(`mkdir error: ${execErr.message}`));
        }
        stream.on("error", (streamErr: Error) => {
          conn.end();
          reject(new Error(`mkdir stream error: ${streamErr.message}`));
        });
        stream.on("close", () => {
          conn.sftp((sftpErr, sftp) => {
            if (sftpErr) {
              conn.end();
              return reject(
                new Error(`SFTP session error: ${sftpErr.message}`),
              );
            }

            let content: Buffer;
            try {
              content = readFileSync(file.localPath);
            } catch (readErr) {
              conn.end();
              return reject(
                new Error(
                  `Failed to read ${file.localPath}: ${(readErr as Error).message}`,
                ),
              );
            }

            sftp.writeFile(file.remotePath, content, (writeErr) => {
              if (writeErr) {
                conn.end();
                return reject(
                  new Error(
                    `Upload failed for ${file.remotePath}: ${writeErr.message}`,
                  ),
                );
              }

              sftp.stat(file.remotePath, (statErr, stats) => {
                if (statErr || stats.size !== content.length) {
                  conn.end();
                  return reject(
                    new Error(
                      `Upload verification failed for ${file.remotePath}: expected ${content.length} bytes, got ${
                        statErr ? `stat error: ${statErr.message}` : stats.size
                      }`,
                    ),
                  );
                }
                sftp.end();
                writeNext();
              });
            });
          });
        });
      });
    };

    conn.on("ready", writeNext);
    conn.on("error", (connErr: Error) => {
      conn.end();
      reject(new Error(`SSH connection error: ${connErr.message}`));
    });

    conn.connect(getSSHConnectOptions(config));
  });
};

const DEV_DEPLOY_DIR = path.resolve(__dirname, "..", "scripts");
const PROD_DEPLOY_DIR = path.resolve(__dirname, "..", "..", "src", "scripts");

export const getDeployScriptsDir = (): string => {
  if (existsSync(DEV_DEPLOY_DIR)) return DEV_DEPLOY_DIR;
  return PROD_DEPLOY_DIR;
};
