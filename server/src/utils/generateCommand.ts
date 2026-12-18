import env from "../config/env";
import { shellQuote } from "./ssh";

export interface IEnvironment {
  id?: string;
  key: string;
  value: string;
  isVisible?: boolean;
}

export type ProjectType = "next" | "react" | "static" | "express" | "nest";

export type PackageManagerEnumType = "n/a" | "npm" | "pnpm" | "yarn" | "bun";

export interface ProjectFormData {
  _id?: string;
  name?: string;
  description?: string;
  clone_url?: string;
  branch?: string;
  port?: number;
  typescript?: boolean;
  type?: ProjectType;
  build_script?: string;
  package_manager?: PackageManagerEnumType;
  run_script?: string;
  main_dir?: string;
  status?: "active" | "failed";
  is_deployed?: boolean;
  environments?: IEnvironment[];
  production_url?: string;
  created_at?: Date;
  updated_at?: Date;
}

export interface DeployCommandOptions {
  domain?: string;
  cfZoneId?: string;
  cfToken?: string;
  hostIp?: string;
  email?: string;
  version?: string;
}

export function buildDeployCommand(
  project: ProjectFormData,
  options: DeployCommandOptions = {},
): string {
  const {
    name,
    clone_url,
    branch,
    type,
    port,
    main_dir,
    environments,
    run_script,
    build_script,
    package_manager,
  } = project;

  const envLines = [
    ...(environments ?? []).map((item) => `${item.key}=${item.value}`),
    ...(options.version ? [`DEPLOY_VERSION=${options.version}`] : []),
  ];
  const envB64 =
    envLines.length > 0
      ? Buffer.from(envLines.join("\n"), "utf8").toString("base64")
      : "";

  const PROJECT_NAME = (name ?? "").toLowerCase().trim();
  const REPO_URL = (clone_url ?? "").trim();
  const BRANCH = (branch ?? "main").trim() || "main";
  const APP_TYPE = (type ?? "").toLowerCase().trim();
  const SUB_DIR = (main_dir ?? ".").trim() || ".";
  const PACKAGE_MANAGER = (package_manager ?? "n/a").toLowerCase().trim();
  const BUILD_SCRIPT = (build_script ?? "").trim();

  const baseFlags = [
    `--project ${shellQuote(PROJECT_NAME)}`,
    `--git_url ${shellQuote(REPO_URL)}`,
    `--branch ${shellQuote(BRANCH)}`,
    `--type ${shellQuote(APP_TYPE)}`,
    `--sub_dir ${shellQuote(SUB_DIR)}`,
    `--package_manager ${shellQuote(PACKAGE_MANAGER)}`,
    ...(BUILD_SCRIPT && BUILD_SCRIPT !== "n/a"
      ? [`--build_script ${shellQuote(BUILD_SCRIPT)}`]
      : []),
    `--env_b64 ${shellQuote(envB64)}`,
    `--domain ${shellQuote(options.domain ?? env.DOMAIN ?? "")}`,
    `--cf_zone_id ${shellQuote(options.cfZoneId ?? env.CF_ZONE_ID ?? "")}`,
    `--cf_token ${shellQuote(options.cfToken ?? env.CF_API_TOKEN ?? "")}`,
    `--host_ip ${shellQuote(options.hostIp ?? "")}`,
    `--email ${shellQuote(options.email ?? env.EMAIL ?? "prodpilot@localhost")}`,
  ];

  if (type === "react" || type === "static") {
    return `bash ./client.sh ${baseFlags.join(" ")}`;
  }

  if (type === "next" || type === "express" || type === "nest") {
    if (!port) {
      throw new Error("PORT is required for server applications");
    }

    const PORT = port.toString();
    const RUN_CMD = (run_script ?? "").trim() || "npm run start";

    const serverFlags = [
      ...baseFlags.slice(0, 4),
      `--port ${shellQuote(PORT)}`,
      ...baseFlags.slice(4),
      `--run_cmd ${shellQuote(RUN_CMD)}`,
    ];

    return `bash ./server.sh ${serverFlags.join(" ")}`;
  }

  throw new Error(`Unsupported project type: ${type}`);
}
