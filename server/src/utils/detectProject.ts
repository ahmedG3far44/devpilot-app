const GITHUB_API = "https://api.github.com";
const MAX_APP_CANDIDATES = 12;
const MAX_DIRECTORIES = 50;

const IGNORED_SEGMENTS = new Set([
  "node_modules",
  ".git",
  ".github",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".output",
  "coverage",
  "public",
  "vendor",
  "tmp",
  ".cache",
  ".turbo",
  ".vercel",
]);

export type DeployType = "next" | "react" | "static" | "express" | "nest";

export type DetectedFramework =
  | "next"
  | "nest"
  | "express"
  | "vite"
  | "astro"
  | "cra"
  | "react"
  | "angular"
  | "nuxt"
  | "node"
  | "static";

export interface DetectedApp {
  id: string;
  name: string;
  path: string;
  type: DeployType;
  framework: DetectedFramework;
  frameworkLabel: string;
  typescript: boolean;
  packageManager: "npm" | "pnpm" | "yarn";
  buildScript: string;
  runScript: string;
  confidence: "high" | "medium" | "low";
  signals: string[];
}

export interface DetectedDirectory {
  path: string;
  name: string;
  framework: DetectedFramework | null;
  frameworkLabel: string | null;
  type: DeployType | null;
  typescript: boolean;
}

export interface DetectionResult {
  branch: string;
  apps: DetectedApp[];
  directories: DetectedDirectory[];
  truncated: boolean;
}

export class DetectionError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "DetectionError";
    this.status = status;
  }
}

interface GithubTreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  size?: number;
}

interface PackageJsonShape {
  name?: string;
  private?: boolean;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  workspaces?: unknown;
}

interface DetectOptions {
  token: string;
  owner: string;
  repo: string;
  branch?: string;
}

async function githubJson<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`${GITHUB_API}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "ProdPilot",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (!response.ok) {
    let message = `GitHub request failed (${response.status})`;
    try {
      const body = (await response.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // keep the generic message
    }
    throw new DetectionError(message, response.status);
  }

  return (await response.json()) as T;
}

async function resolveBranch(
  token: string,
  owner: string,
  repo: string,
  branch?: string,
): Promise<string> {
  if (branch) return branch;
  const info = await githubJson<{ default_branch?: string }>(
    token,
    `/repos/${owner}/${repo}`,
  );
  return info.default_branch || "main";
}

async function fetchTree(
  token: string,
  owner: string,
  repo: string,
  ref: string,
): Promise<{ entries: GithubTreeEntry[]; truncated: boolean }> {
  const tree = await githubJson<{ tree?: GithubTreeEntry[]; truncated?: boolean }>(
    token,
    `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
  );
  return { entries: tree.tree ?? [], truncated: Boolean(tree.truncated) };
}

async function fetchPackageJson(
  token: string,
  owner: string,
  repo: string,
  dir: string,
  ref: string,
): Promise<PackageJsonShape | null> {
  const file = dir ? `${dir}/package.json` : "package.json";
  try {
    const data = await githubJson<{
      content?: string;
      encoding?: string;
      type?: string;
    }>(
      token,
      `/repos/${owner}/${repo}/contents/${file}?ref=${encodeURIComponent(ref)}`,
    );
    if (!data?.content || data.type === "dir") return null;
    const raw = Buffer.from(
      data.content,
      (data.encoding as BufferEncoding) || "base64",
    ).toString("utf8");
    return JSON.parse(raw) as PackageJsonShape;
  } catch (error) {
    if (error instanceof DetectionError && error.status === 404) return null;
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function groupFilesByDir(entries: GithubTreeEntry[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (entry.type !== "blob") continue;
    const parts = entry.path.split("/");
    const name = parts.pop();
    if (!name) continue;
    const dir = parts.join("/");
    let files = map.get(dir);
    if (!files) {
      files = new Set<string>();
      map.set(dir, files);
    }
    files.add(name);
  }
  return map;
}

function hasMatchingFile(files: Set<string>, pattern: RegExp): boolean {
  for (const file of files) {
    if (pattern.test(file)) return true;
  }
  return false;
}

function hasTypeScriptSources(entries: GithubTreeEntry[], dir: string): boolean {
  const prefix = dir ? `${dir}/` : "";
  return entries.some((entry) => {
    if (entry.type !== "blob" || !entry.path.startsWith(prefix)) return false;
    const relative = entry.path.slice(prefix.length);
    if (
      relative
        .split("/")
        .some((segment) => IGNORED_SEGMENTS.has(segment))
    ) {
      return false;
    }
    const name = relative.split("/").pop() ?? "";
    return (
      /\.(ts|tsx|mts|cts)$/.test(name) ||
      /^tsconfig(\.[^/]+)?\.json$/.test(name)
    );
  });
}

function detectPackageManager(
  dirFiles: Set<string>,
  rootFiles: Set<string>,
): "npm" | "pnpm" | "yarn" {
  if (dirFiles.has("pnpm-lock.yaml") || rootFiles.has("pnpm-lock.yaml")) {
    return "pnpm";
  }
  if (dirFiles.has("yarn.lock") || rootFiles.has("yarn.lock")) {
    return "yarn";
  }
  return "npm";
}

function isWorkspaceRoot(
  pkg: PackageJsonShape,
  rootFiles: Set<string>,
): boolean {
  return (
    pkg.workspaces !== undefined ||
    rootFiles.has("pnpm-workspace.yaml") ||
    rootFiles.has("lerna.json") ||
    rootFiles.has("nx.json") ||
    rootFiles.has("turbo.json")
  );
}

function buildAppPath(dir: string): string {
  return dir ? `./${dir}` : "./";
}

function dirName(dir: string, repo: string): string {
  if (!dir) return repo;
  const parts = dir.split("/").filter(Boolean);
  return parts[parts.length - 1] || repo;
}

function inferFromPackage(
  dir: string,
  repo: string,
  pkg: PackageJsonShape,
  dirFiles: Set<string>,
  rootFiles: Set<string>,
  hasTsSources: boolean,
): DetectedApp | null {
  const deps: Record<string, string> = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  const dep = (name: string) => Boolean(deps[name]);
  const scripts = pkg.scripts ?? {};
  const script = (name: string) =>
    typeof scripts[name] === "string" ? scripts[name].trim() : "";

  const signals: string[] = [];
  let type: DeployType;
  let framework: DetectedFramework;
  let frameworkLabel: string;
  let confidence: DetectedApp["confidence"] = "high";

  const hasNext = dep("next") || hasMatchingFile(dirFiles, /^next\.config\.(js|mjs|cjs|ts)$/);
  const hasNest = dep("@nestjs/core") || dirFiles.has("nest-cli.json");
  const hasAstro = dep("astro") || hasMatchingFile(dirFiles, /^astro\.config\.(js|mjs|cjs|ts)$/);
  const hasVite = dep("vite") || hasMatchingFile(dirFiles, /^vite\.config\.(js|mjs|cjs|ts)$/);
  const hasCRA = dep("react-scripts");
  const hasReact = dep("react");
  const hasAngular = dep("@angular/core") || dirFiles.has("angular.json");
  const hasNuxt = dep("nuxt");
  const hasExpress = dep("express");
  const hasFastify = dep("fastify");
  const hasKoa = dep("koa");
  const hasHono = dep("hono");
  const hasIndexHtml = dirFiles.has("index.html");

  if (hasNext) {
    type = "next";
    framework = "next";
    frameworkLabel = "Next.js";
    signals.push("next dependency or config");
  } else if (hasNest) {
    type = "nest";
    framework = "nest";
    frameworkLabel = "NestJS";
    signals.push("@nestjs/core or nest-cli.json");
  } else if (hasAstro) {
    type = "react";
    framework = "astro";
    frameworkLabel = "Astro";
    signals.push("astro dependency or config");
  } else if (hasNuxt) {
    type = "next";
    framework = "nuxt";
    frameworkLabel = "Nuxt";
    confidence = "medium";
    signals.push("nuxt dependency");
  } else if (hasVite) {
    type = "react";
    framework = "vite";
    frameworkLabel = "Vite";
    signals.push("vite dependency or config");
  } else if (hasAngular) {
    type = "react";
    framework = "angular";
    frameworkLabel = "Angular";
    confidence = "medium";
    signals.push("@angular/core or angular.json");
  } else if (hasCRA) {
    type = "react";
    framework = "cra";
    frameworkLabel = "Create React App";
    signals.push("react-scripts dependency");
  } else if (hasReact) {
    type = "react";
    framework = "react";
    frameworkLabel = "React";
    signals.push("react dependency");
  } else if (hasExpress) {
    type = "express";
    framework = "express";
    frameworkLabel = "Express";
    signals.push("express dependency");
  } else if (hasFastify) {
    type = "express";
    framework = "node";
    frameworkLabel = "Fastify";
    confidence = "medium";
    signals.push("fastify dependency");
  } else if (hasKoa) {
    type = "express";
    framework = "node";
    frameworkLabel = "Koa";
    confidence = "medium";
    signals.push("koa dependency");
  } else if (hasHono) {
    type = "express";
    framework = "node";
    frameworkLabel = "Hono";
    confidence = "medium";
    signals.push("hono dependency");
  } else if (script("start") && !script("build")) {
    type = "express";
    framework = "node";
    frameworkLabel = "Node.js app";
    confidence = "medium";
    signals.push("start script without build script");
  } else if (script("build")) {
    type = "react";
    framework = "static";
    frameworkLabel = "Static bundle";
    confidence = "medium";
    signals.push("build script produces a static bundle");
  } else if (hasIndexHtml) {
    type = "static";
    framework = "static";
    frameworkLabel = "Static site";
    signals.push("index.html");
  } else {
    return null;
  }

  const packageManager = detectPackageManager(dirFiles, rootFiles);
  const supportsTypeScript = type !== "static";
  const typescript =
    supportsTypeScript &&
    (hasTsSources || dirFiles.has("tsconfig.json") || dep("typescript"));
  if (typescript) signals.push("TypeScript sources");
  if (dirFiles.has("pnpm-lock.yaml") || dirFiles.has("yarn.lock") || dirFiles.has("package-lock.json")) {
    signals.push(`${packageManager} lockfile`);
  }

  const isServerApp =
    type === "next" || type === "express" || type === "nest";

  let runScript = "n/a";
  if (isServerApp) {
    if (script("start")) {
      runScript = `${packageManager} start`;
    } else if (script("start:prod")) {
      runScript = `${packageManager} run start:prod`;
    } else if (script("serve")) {
      runScript = `${packageManager} run serve`;
    } else {
      runScript =
        type === "nest"
          ? `${packageManager} run start:prod`
          : `${packageManager} start`;
    }
  }

  const buildScript =
    type === "static" ? "n/a" : `${packageManager} run build`;
  if (type !== "static" && !script("build")) {
    confidence = confidence === "high" ? "medium" : confidence;
    signals.push("no build script declared (using default)");
  }

  return {
    id: buildAppPath(dir),
    name: dirName(dir, repo),
    path: buildAppPath(dir),
    type,
    framework,
    frameworkLabel,
    typescript,
    packageManager,
    buildScript,
    runScript,
    confidence,
    signals,
  };
}

function staticApp(dir: string, repo: string): DetectedApp {
  return {
    id: buildAppPath(dir),
    name: dirName(dir, repo),
    path: buildAppPath(dir),
    type: "static",
    framework: "static",
    frameworkLabel: "Static site",
    typescript: false,
    packageManager: "npm",
    buildScript: "n/a",
    runScript: "n/a",
    confidence: "high",
    signals: ["index.html"],
  };
}

function collectDirectories(
  entries: GithubTreeEntry[],
  repo: string,
  apps: DetectedApp[],
): DetectedDirectory[] {
  const paths = new Set<string>([""]);
  for (const entry of entries) {
    if (entry.type !== "tree") continue;
    const segments = entry.path.split("/").filter(Boolean);
    if (segments.length === 0 || segments.length > 2) continue;
    if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) continue;
    paths.add(segments.join("/"));
  }

  const appsByPath = new Map(apps.map((app) => [app.path, app]));

  return Array.from(paths)
    .sort((a, b) => {
      const depth =
        a.split("/").filter(Boolean).length -
        b.split("/").filter(Boolean).length;
      if (depth !== 0) return depth;
      return a.localeCompare(b);
    })
    .slice(0, MAX_DIRECTORIES)
    .map((dir) => {
      const path = dir ? `./${dir}` : "./";
      const app = appsByPath.get(path);
      return {
        path,
        name: dir ? (dir.split("/").pop() ?? dir) : repo,
        framework: app?.framework ?? null,
        frameworkLabel: app?.frameworkLabel ?? null,
        type: app?.type ?? null,
        typescript: app?.typescript ?? false,
      };
    });
}

export async function detectRepositoryApps(
  options: DetectOptions,
): Promise<DetectionResult> {
  const { token, owner, repo } = options;

  let branch = await resolveBranch(token, owner, repo, options.branch);
  let tree: { entries: GithubTreeEntry[]; truncated: boolean };
  try {
    tree = await fetchTree(token, owner, repo, branch);
  } catch (error) {
    if (
      error instanceof DetectionError &&
      error.status === 404 &&
      options.branch
    ) {
      branch = await resolveBranch(token, owner, repo);
      tree = await fetchTree(token, owner, repo, branch);
    } else {
      throw error;
    }
  }

  const { entries, truncated } = tree;
  const filesByDir = groupFilesByDir(entries);
  const rootFiles = filesByDir.get("") ?? new Set<string>();

  const packageDirs = entries
    .filter(
      (entry) =>
        entry.type === "blob" &&
        (entry.path === "package.json" ||
          entry.path.endsWith("/package.json")),
    )
    .map((entry) => entry.path.slice(0, -"/package.json".length))
    .filter(
      (dir) =>
        !dir.split("/").some((segment) => IGNORED_SEGMENTS.has(segment)),
    )
    .filter((dir) => dir.split("/").filter(Boolean).length <= 2)
    .slice(0, MAX_APP_CANDIDATES);

  const apps: DetectedApp[] = [];

  if (packageDirs.length > 0) {
    const packages = await Promise.all(
      packageDirs.map((dir) =>
        fetchPackageJson(token, owner, repo, dir, branch),
      ),
    );

    packageDirs.forEach((dir, index) => {
      const pkg = packages[index];
      if (!pkg) return;

      const dirFiles = filesByDir.get(dir) ?? new Set<string>();
      if (
        dir === "" &&
        isWorkspaceRoot(pkg, rootFiles) &&
        packageDirs.some((candidate) => candidate !== "")
      ) {
        return;
      }

      const app = inferFromPackage(
        dir,
        repo,
        pkg,
        dirFiles,
        rootFiles,
        hasTypeScriptSources(entries, dir),
      );
      if (app) apps.push(app);
    });
  }

  if (apps.length === 0 && packageDirs.length === 0) {
    const htmlDirs = entries
      .filter(
        (entry) =>
          entry.type === "blob" &&
          (entry.path === "index.html" ||
            entry.path.endsWith("/index.html")),
      )
      .map((entry) => entry.path.slice(0, -"/index.html".length))
      .filter(
        (dir) =>
          !dir.split("/").some((segment) => IGNORED_SEGMENTS.has(segment)) &&
          dir.split("/").filter(Boolean).length <= 2,
      )
      .slice(0, MAX_APP_CANDIDATES);

    apps.push(...htmlDirs.map((dir) => staticApp(dir, repo)));
  }

  apps.sort((a, b) => {
    const depth = a.path.split("/").length - b.path.split("/").length;
    if (depth !== 0) return depth;
    return a.path.localeCompare(b.path);
  });

  return {
    branch,
    apps,
    directories: collectDirectories(entries, repo, apps),
    truncated,
  };
}
