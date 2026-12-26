import fs from "fs";
import path from "path";

const DEPLOY_SCRIPTS = [
  "server.sh",
  "server-runtime.sh",
  "client.sh",
  "redeploy.sh",
  "sync_env.sh",
  "clean.sh",
];

function resolveDeployDir(): string {
  const candidates = [
    path.join(process.cwd(), "src", "deploy"),
    path.join(process.cwd(), "dist", "deploy"),
    path.join(__dirname, "..", "deploy"),
    path.join(__dirname, "..", "..", "src", "deploy"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "redeploy.sh"))) {
      return candidate;
    }
  }
  throw new Error("Deployment scripts could not be located on the API host");
}

function normalizeLf(value: string): string {
  return value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function loadScripts(): Record<string, string> {
  const dir = resolveDeployDir();
  const scripts: Record<string, string> = {};
  for (const name of DEPLOY_SCRIPTS) {
    const file = path.join(dir, name);
    if (fs.existsSync(file)) {
      scripts[name] = normalizeLf(fs.readFileSync(file, "utf8"));
    }
  }
  return scripts;
}

function b64(value: string): string {
  return Buffer.from(normalizeLf(value), "utf8").toString("base64");
}

export interface PrepareScriptOptions {
  scriptsPath?: string;
  sudoPassword?: string;
}

function buildScriptInstallers(
  scripts: Record<string, string>,
  scriptsPath: string,
  verbose: boolean,
): string {
  return Object.entries(scripts)
    .map(
      ([name, content]) => `
script_tmp=$(mktemp)
printf '%s' '${b64(content)}' | base64 -d > "$script_tmp"
chmod 755 "$script_tmp"
run_sudo mv "$script_tmp" "${scriptsPath}/${name}"
${
        verbose ? `\nsay "   installed ${name}"` : ""
      }`,
    )
    .join("\n");
}

export function buildSyncScriptsScript(
  options: PrepareScriptOptions = {},
): string {
  const scriptsPath = options.scriptsPath || "/opt/devpilot/scripts";
  const scripts = loadScripts();
  const passwordB64 = options.sudoPassword
    ? Buffer.from(options.sudoPassword, "utf8").toString("base64")
    : "";
  const scriptInstallers = buildScriptInstallers(scripts, scriptsPath, false);

  return normalizeLf(`#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPTS_PATH="${scriptsPath}"
SUDO_PASS=$(printf '%s' '${passwordB64}' | base64 -d 2>/dev/null || true)
LOGIN_USER="$(id -un)"
LOGIN_GROUP="$(id -gn)"

run_sudo() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif [ -n "\${SUDO_PASS:-}" ]; then
    printf '%s\\n' "$SUDO_PASS" | sudo -S -p '' "$@"
  else
    sudo -n "$@"
  fi
}

run_sudo mkdir -p /var/www /var/log/devpilot /var/log/nginx "$SCRIPTS_PATH"
run_sudo chown "$LOGIN_USER":"$LOGIN_GROUP" /var/www 2>/dev/null || true
run_sudo chown -R "$LOGIN_USER":"$LOGIN_GROUP" "$SCRIPTS_PATH" /var/log/devpilot 2>/dev/null || true
${scriptInstallers}
run_sudo chmod +x "$SCRIPTS_PATH"/*.sh || true
`);
}

export function buildPrepareScript(options: PrepareScriptOptions = {}): string {
  const scriptsPath = options.scriptsPath || "/opt/devpilot/scripts";
  const scripts = loadScripts();
  const passwordB64 = options.sudoPassword
    ? Buffer.from(options.sudoPassword, "utf8").toString("base64")
    : "";

  const scriptInstallers = buildScriptInstallers(scripts, scriptsPath, true);

  return normalizeLf(`#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPTS_PATH="${scriptsPath}"
SUDO_PASS=$(printf '%s' '${passwordB64}' | base64 -d 2>/dev/null || true)
LOGIN_USER="$(id -un)"
LOGIN_GROUP="$(id -gn)"
LOGIN_HOME="$HOME"
PKG_MANAGER=""
APT_MISSING=()
RPM_MISSING=()
SPEC_JSON="{}"
CPU_CORES=0
RAM_MB=0
STORAGE_GB=0
OS_NAME=""
ARCH=""
HOST_NAME=""

say() { echo -e "$*"; }

run_sudo() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif [ -n "\${SUDO_PASS:-}" ]; then
    printf '%s\\n' "$SUDO_PASS" | sudo -S -p '' "$@"
  else
    sudo -n "$@"
  fi
}

fail() {
  echo "PREPARE_STATUS:FAILED"
  echo "PREPARE_ERROR:$*"
  exit 1
}

trap 'echo "PREPARE_STATUS:FAILED"; echo "PREPARE_ERROR:command failed at line $LINENO"' ERR

if command -v apt-get >/dev/null 2>&1; then
  PKG_MANAGER="apt"
elif command -v dnf >/dev/null 2>&1; then
  PKG_MANAGER="dnf"
elif command -v yum >/dev/null 2>&1; then
  PKG_MANAGER="yum"
else
  fail "No supported package manager found (apt/dnf/yum)"
fi

say "🔎 [1/7] Detecting installed tooling on $PKG_MANAGER-based host..."

apt_installed() { dpkg -s "$1" >/dev/null 2>&1; }
rpm_installed() { rpm -q "$1" >/dev/null 2>&1; }

require_pkg() {
  local name="$1"
  if [ "$PKG_MANAGER" = "apt" ]; then
    apt_installed "$name" || APT_MISSING+=("$name")
  else
    rpm_installed "$name" || RPM_MISSING+=("$name")
  fi
}

if [ "$PKG_MANAGER" = "apt" ]; then
  for pkg in git curl jq nginx certbot python3-certbot-nginx dnsutils build-essential ca-certificates iproute2 util-linux; do
    require_pkg "$pkg"
  done
else
  for pkg in git curl jq nginx certbot python3-certbot-nginx bind-utils gcc gcc-c++ make ca-certificates iproute util-linux; do
    require_pkg "$pkg"
  done
fi

NODE_MAJOR=""
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
fi

if [ "\${#APT_MISSING[@]}" -gt 0 ]; then
  say "📦 Installing missing packages: \${APT_MISSING[*]}"
  run_sudo env DEBIAN_FRONTEND=noninteractive apt-get update
  run_sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y "\${APT_MISSING[@]}"
elif [ "\${#RPM_MISSING[@]}" -gt 0 ]; then
  say "📦 Installing missing packages: \${RPM_MISSING[*]}"
  run_sudo "$PKG_MANAGER" install -y "\${RPM_MISSING[@]}"
else
  say "   ✅ Base packages already installed."
fi

say "🟢 [2/7] Checking Node.js (requires >= 20)..."
if [ -z "$NODE_MAJOR" ] || [ "$NODE_MAJOR" -lt 20 ] 2>/dev/null; then
  say "   Installing Node.js 20 from NodeSource..."
  NODESOURCE_URL="https://deb.nodesource.com/setup_20.x"
  if [ "$PKG_MANAGER" != "apt" ]; then
    NODESOURCE_URL="https://rpm.nodesource.com/setup_20.x"
  fi
  curl -fsSL "$NODESOURCE_URL" -o /tmp/devpilot-nodesource.sh
  run_sudo bash /tmp/devpilot-nodesource.sh
  if [ "$PKG_MANAGER" = "apt" ]; then
    run_sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
  else
    run_sudo "$PKG_MANAGER" install -y nodejs
  fi
else
  say "   ✅ Node.js $(node -v) already installed."
fi

if ! command -v npm >/dev/null 2>&1; then
  say "   Installing npm..."
  if [ "$PKG_MANAGER" = "apt" ]; then
    run_sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y npm
  else
    run_sudo "$PKG_MANAGER" install -y npm
  fi
fi

say "♻️  [3/7] Checking PM2 and package managers..."
if ! command -v pm2 >/dev/null 2>&1; then
  run_sudo npm install -g pm2
else
  say "   ✅ PM2 $(pm2 -v 2>/dev/null || echo installed) already installed."
fi
if ! command -v pnpm >/dev/null 2>&1; then
  run_sudo npm install -g pnpm >/dev/null 2>&1 || true
fi
if ! command -v yarn >/dev/null 2>&1; then
  run_sudo npm install -g yarn >/dev/null 2>&1 || true
fi

say "📁 [4/7] Preparing directories..."
run_sudo mkdir -p /var/www /var/log/devpilot /var/log/nginx "$SCRIPTS_PATH"
run_sudo chown "$LOGIN_USER":"$LOGIN_GROUP" /var/www 2>/dev/null || true
run_sudo chown -R "$LOGIN_USER":"$LOGIN_GROUP" "$SCRIPTS_PATH" /var/log/devpilot 2>/dev/null || true

# Traffic stats are parsed from per-site access logs, so keep them rotated.
cat <<'DEVPILOT_LOGROTATE' > /tmp/devpilot-logrotate
/var/log/nginx/*.access.log /var/log/nginx/*.error.log /var/log/devpilot/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    sharedscripts
    postrotate
        [ -f /var/run/nginx.pid ] && kill -USR1 $(cat /var/run/nginx.pid) 2>/dev/null || true
    endscript
}
DEVPILOT_LOGROTATE
run_sudo mv /tmp/devpilot-logrotate /etc/logrotate.d/devpilot

say "📜 [5/7] Installing ProdPilot deployment scripts into $SCRIPTS_PATH..."
${scriptInstallers}
run_sudo chmod +x "$SCRIPTS_PATH"/*.sh || true

say "⚙️  [6/7] Enabling services..."
run_sudo systemctl enable --now nginx >/dev/null 2>&1 || true
if command -v pm2 >/dev/null 2>&1; then
  pm2 save >/dev/null 2>&1 || true
  STARTUP_CMD=$(pm2 startup systemd -u "$LOGIN_USER" --hp "$LOGIN_HOME" 2>/dev/null | tail -n 1 || true)
  case "$STARTUP_CMD" in
    sudo*) run_sudo bash -c "\${STARTUP_CMD#sudo }" >/dev/null 2>&1 || true ;;
  esac
fi

say "📊 [7/7] Collecting machine specifications..."
CPU_CORES=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 0)
RAM_MB=$(free -m 2>/dev/null | awk '/^Mem:/{print $2}' || echo 0)
STORAGE_GB=$(df -BG / 2>/dev/null | awk 'NR==2{gsub(/G/,"",$2); print $2}' || echo 0)
if [ -f /etc/os-release ]; then
  OS_NAME=$(. /etc/os-release && echo "\${PRETTY_NAME:-unknown}")
fi
ARCH=$(uname -m)
HOST_NAME=$(hostname)
NODE_VERSION=$(node -v 2>/dev/null || true)
NPM_VERSION=$(npm -v 2>/dev/null || true)
NGINX_VERSION=$(nginx -v 2>&1 | sed 's#^nginx/##' || true)
GIT_VERSION=$(git --version 2>/dev/null | awk '{print $3}' || true)
PM2_VERSION=$(pm2 -v 2>/dev/null || true)
TOOLS=$(for tool in git node npm pnpm yarn nginx pm2 jq certbot dig; do
  if command -v "$tool" >/dev/null 2>&1; then printf '"%s",' "$tool"; fi
done | sed 's/,$//')

SPEC_JSON=$(jq -c -n \\
  --argjson cpu "\${CPU_CORES:-0}" \\
  --argjson ram "\${RAM_MB:-0}" \\
  --argjson storage "\${STORAGE_GB:-0}" \\
  --arg os "\${OS_NAME:-unknown}" \\
  --arg arch "$ARCH" \\
  --arg hostname "$HOST_NAME" \\
  --arg node "$NODE_VERSION" \\
  --arg npm "$NPM_VERSION" \\
  --arg nginx "$NGINX_VERSION" \\
  --arg git "$GIT_VERSION" \\
  --arg pm2 "$PM2_VERSION" \\
  --argjson tools "[$TOOLS]" \\
  '{cpu_cores:$cpu, ram_mb:$ram, storage_gb:$storage, os:$os, arch:$arch, hostname:$hostname, node_version:$node, npm_version:$npm, nginx_version:$nginx, git_version:$git, pm2_version:$pm2, tools:$tools}')

echo "DEVPILOT_SPECS:$SPEC_JSON"
echo "PREPARE_STATUS:SUCCESS"
`);
}

export function parseSpecsOutput(output: string): Record<string, unknown> | null {
  const marker = "DEVPILOT_SPECS:";
  const markerIndex = output.lastIndexOf(marker);
  if (markerIndex === -1) return null;

  let payload = output.slice(markerIndex + marker.length).replace(/\r/g, "");
  const statusIndex = payload.indexOf("PREPARE_STATUS:");
  if (statusIndex !== -1) payload = payload.slice(0, statusIndex);
  payload = payload.trim();
  if (!payload) return null;

  try {
    const parsed: unknown = JSON.parse(payload);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
