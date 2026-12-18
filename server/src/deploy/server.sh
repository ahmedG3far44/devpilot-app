#!/usr/bin/env bash

set -Eeuo pipefail

export GIT_TERMINAL_PROMPT=0

SUDO_PASS=""
if [ -n "${DEVPILOT_SUDO_PASS_B64:-}" ]; then
    SUDO_PASS=$(printf '%s' "$DEVPILOT_SUDO_PASS_B64" | base64 -d 2>/dev/null || true)
fi

GIT_TOKEN=""
if [ -n "${DEVPILOT_GIT_TOKEN_B64:-}" ]; then
    GIT_TOKEN=$(printf '%s' "$DEVPILOT_GIT_TOKEN_B64" | base64 -d 2>/dev/null || true)
fi

run_sudo() {
    if [ "$(id -u)" -eq 0 ]; then
        "$@"
    elif [ -n "${SUDO_PASS:-}" ]; then
        printf '%s\n' "$SUDO_PASS" | sudo -S -p '' "$@"
    else
        sudo -n "$@"
    fi
}

git_with_auth() {
    if [ -n "${GIT_TOKEN:-}" ] && [[ "${REPO_URL:-}" == https://github.com/* ]]; then
        local auth_b64
        auth_b64=$(printf 'x-access-token:%s' "$GIT_TOKEN" | base64 | tr -d '\n')
        git -c "http.extraHeader=AUTHORIZATION: basic ${auth_b64}" "$@"
    else
        git "$@"
    fi
}

resolve_dns_a_all() {
    local domain="$1"
    local ips=""
    if command -v dig >/dev/null 2>&1; then
        ips=$(dig @8.8.8.8 "$domain" A +short 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)
    fi
    if [ -z "$ips" ] && command -v nslookup >/dev/null 2>&1; then
        ips=$(nslookup -type=A "$domain" 8.8.8.8 2>/dev/null | awk '/^Address: /{print $2}' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)
    fi
    if [ -z "$ips" ]; then
        ips=$(curl -fsS "https://dns.google/resolve?name=${domain}&type=A" 2>/dev/null | jq -r '.Answer[]? | select(.type==1) | .data' 2>/dev/null || true)
    fi
    if [ -z "$ips" ] && command -v getent >/dev/null 2>&1; then
        ips=$(getent ahostsv4 "$domain" 2>/dev/null | awk '{print $1}' | sort -u || true)
    fi
    printf '%s' "$ips"
}

write_nginx_site() {
    local domain="$1"
    local tmp_conf="$2"
    if [ -d "/etc/nginx/sites-available" ] && [ -d "/etc/nginx/sites-enabled" ]; then
        local nginx_conf="/etc/nginx/sites-available/$domain"
        run_sudo mv "$tmp_conf" "$nginx_conf"
        run_sudo chmod 644 "$nginx_conf"
        run_sudo ln -sf "$nginx_conf" "/etc/nginx/sites-enabled/$domain"
    else
        run_sudo mkdir -p /etc/nginx/conf.d
        local nginx_conf="/etc/nginx/conf.d/${domain}.conf"
        run_sudo mv "$tmp_conf" "$nginx_conf"
        run_sudo chmod 644 "$nginx_conf"
    fi
}

is_private_ip() {
    local ip="$1"
    [[ "$ip" =~ ^10\. ]] && return 0
    [[ "$ip" =~ ^127\. ]] && return 0
    [[ "$ip" =~ ^192\.168\. ]] && return 0
    [[ "$ip" =~ ^169\.254\. ]] && return 0
    [[ "$ip" =~ ^172\.(1[6-9]|2[0-9]|3[0-1])\. ]] && return 0
    [[ "$ip" =~ ^100\.(6[4-9]|[7-9][0-9]|1[0-1][0-9]|12[0-7])\. ]] && return 0
    return 1
}

setup_cloudflare_dns01_hooks() {
    run_sudo mkdir -p /etc/letsencrypt

    local tmp_env="/tmp/devpilot-cf-$$.env"
    {
        printf "CF_ZONE_ID=%q\n" "$CF_ZONE_ID"
        printf "CF_API_TOKEN=%q\n" "$CF_API_TOKEN"
    } > "$tmp_env"
    run_sudo mv "$tmp_env" /etc/letsencrypt/devpilot-cf.env
    run_sudo chown root:root /etc/letsencrypt/devpilot-cf.env
    run_sudo chmod 600 /etc/letsencrypt/devpilot-cf.env

    local tmp_auth="/tmp/devpilot-cf-auth-$$.sh"
    cat <<'HOOK_EOF' > "$tmp_auth"
#!/usr/bin/env bash
set -euo pipefail
source /etc/letsencrypt/devpilot-cf.env

RECORD_NAME="_acme-challenge.${CERTBOT_DOMAIN}"
RESPONSE=$(curl -fsS -X POST \
  "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records" \
  -H "Authorization: Bearer ${CF_API_TOKEN}" \
  -H "Content-Type: application/json" \
  --data "$(jq -n --arg name "$RECORD_NAME" --arg content "$CERTBOT_VALIDATION" \
    '{type:"TXT", name:$name, content:$content, ttl:60}')")

RECORD_ID=$(echo "$RESPONSE" | jq -r '.result.id // empty')
if [ -z "$RECORD_ID" ]; then
    echo "Cloudflare TXT creation failed: $RESPONSE" >&2
    exit 1
fi

mkdir -p /tmp/certbot-cf
echo "$RECORD_ID" > "/tmp/certbot-cf/${CERTBOT_DOMAIN}_${CERTBOT_VALIDATION}.id"

for _ in $(seq 1 18); do
    FOUND=""
    if command -v dig >/dev/null 2>&1; then
        FOUND=$(dig @1.1.1.1 "$RECORD_NAME" TXT +short 2>/dev/null | tr -d '"' || true)
    fi
    if [ -z "$FOUND" ]; then
        FOUND=$(curl -fsS "https://dns.google/resolve?name=${RECORD_NAME}&type=TXT" 2>/dev/null | jq -r '.Answer[]?.data // empty' | tr -d '"' || true)
    fi
    if echo "$FOUND" | grep -Fq "$CERTBOT_VALIDATION"; then
        sleep 5
        exit 0
    fi
    sleep 5
done
HOOK_EOF
    run_sudo mv "$tmp_auth" /etc/letsencrypt/devpilot-cf-auth.sh
    run_sudo chown root:root /etc/letsencrypt/devpilot-cf-auth.sh
    run_sudo chmod 700 /etc/letsencrypt/devpilot-cf-auth.sh

    local tmp_cleanup="/tmp/devpilot-cf-cleanup-$$.sh"
    cat <<'HOOK_EOF' > "$tmp_cleanup"
#!/usr/bin/env bash
set -euo pipefail
source /etc/letsencrypt/devpilot-cf.env

ID_FILE="/tmp/certbot-cf/${CERTBOT_DOMAIN}_${CERTBOT_VALIDATION}.id"
if [ -f "$ID_FILE" ]; then
    RECORD_ID=$(cat "$ID_FILE")
    rm -f "$ID_FILE"
    if [ -n "$RECORD_ID" ]; then
        curl -fsS -X DELETE \
          "https://api.cloudflare.com/client/v4/zones/${CF_ZONE_ID}/dns_records/${RECORD_ID}" \
          -H "Authorization: Bearer ${CF_API_TOKEN}" \
          -H "Content-Type: application/json" >/dev/null || true
    fi
fi
HOOK_EOF
    run_sudo mv "$tmp_cleanup" /etc/letsencrypt/devpilot-cf-cleanup.sh
    run_sudo chown root:root /etc/letsencrypt/devpilot-cf-cleanup.sh
    run_sudo chmod 700 /etc/letsencrypt/devpilot-cf-cleanup.sh
}

issue_ssl_dns01_server() {
    echo -e "   🔐 Issuing SSL certificate via Cloudflare DNS-01 challenge..."
    setup_cloudflare_dns01_hooks

    run_sudo certbot certonly \
        --manual \
        --preferred-challenges dns \
        --manual-auth-hook /etc/letsencrypt/devpilot-cf-auth.sh \
        --manual-cleanup-hook /etc/letsencrypt/devpilot-cf-cleanup.sh \
        -d "$FULL_DOMAIN" \
        --cert-name "$FULL_DOMAIN" \
        --non-interactive \
        --agree-tos \
        -m "$EMAIL" \
        --keep-until-expiring

    if ! run_sudo certbot install --nginx --cert-name "$FULL_DOMAIN" -d "$FULL_DOMAIN" --non-interactive --redirect; then
        echo -e "   ⚙️  Configuring Nginx HTTPS reverse proxy block directly..."
        local tmp_ssl_conf="/tmp/devpilot-nginx-ssl-${FULL_DOMAIN}.conf"
        cat <<EOF > "$tmp_ssl_conf"
server {
    listen 80;
    server_name $FULL_DOMAIN;
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl;
    server_name $FULL_DOMAIN;
    ssl_certificate /etc/letsencrypt/live/$FULL_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$FULL_DOMAIN/privkey.pem;
    access_log /var/log/nginx/$FULL_DOMAIN.access.log;
    error_log /var/log/nginx/$FULL_DOMAIN.error.log;
    location / {
        proxy_pass http://localhost:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_cache_bypass \$http_upgrade;
        proxy_buffering off;
        proxy_read_timeout 600;
        proxy_send_timeout 600;
        gzip off;
    }
}
EOF
        write_nginx_site "$FULL_DOMAIN" "$tmp_ssl_conf"
        run_sudo nginx -t
        run_sudo systemctl reload nginx
    fi
}

# =====================================================================
# Deployment script for express / nest / next apps
# =====================================================================

while [[ $# -gt 0 ]]; do
    case "$1" in
        --project)         PROJECT_NAME="$2";    shift 2 ;;
        --git_url)         REPO_URL="$2";        shift 2 ;;
        --branch)          BRANCH="$2";          shift 2 ;;
        --type)            APP_TYPE="$2";        shift 2 ;;
        --port)            PORT="$2";            shift 2 ;;
        --sub_dir)         SUB_DIR="$2";         shift 2 ;;
        --package_manager) PACKAGE_MANAGER="$2"; shift 2 ;;
        --build_script)    BUILD_SCRIPT="$2";    shift 2 ;;
        --env)             ENV_VARS="$2";        shift 2 ;;
        --env_b64)         ENV_B64="$2";         shift 2 ;;
        --run_cmd)         RUN_CMD="$2";         shift 2 ;;
        --run_script)      RUN_CMD="$2";         shift 2 ;;
        --domain)          DOMAIN="$2";          shift 2 ;;
        --cf_zone_id)      CF_ZONE_ID="$2";      shift 2 ;;
        --cf_token)        CF_API_TOKEN="$2";    shift 2 ;;
        --host_ip)         EC2_HOST_IP="$2";     shift 2 ;;
        --email)           EMAIL="$2";           shift 2 ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

RUN_CMD=${RUN_CMD:-"npm run start"}
EMAIL=${EMAIL:-"prodpilot@localhost"}
ENV_VARS=${ENV_VARS:-""}
ENV_B64=${ENV_B64:-""}
PACKAGE_MANAGER=${PACKAGE_MANAGER:-""}
BUILD_SCRIPT=${BUILD_SCRIPT:-""}

CURRENT_STEP="Initialization"

output_json() {
    local status=$1
    local message=$2
    local http_code=${3:-0}
    echo -e "\n------------------------------------------"
    echo -e "📊 SERVER DEPLOYMENT REPORT"
    echo -e "------------------------------------------"
    jq -n \
        --arg project "${PROJECT_NAME:-}" \
        --arg status "$status" \
        --arg url "https://${FULL_DOMAIN:-}" \
        --arg port "${PORT:-}" \
        --arg pm2_name "${PM2_NAME:-}" \
        --argjson status_code "$http_code" \
        --arg error_step "$CURRENT_STEP" \
        --arg message "$message" \
        '{project: $project, status: $status, url: $url, port: $port, pm2_name: $pm2_name, status_code: $status_code, error_step: $error_step, message: $message}'
    exit $([ "$status" == "success" ] && echo 0 || echo 1)
}

error_handler() {
    echo -e "\n❌ [ERROR] Failed at step: $CURRENT_STEP"
    if [ "$CURRENT_STEP" == "PM2 Deployment" ] && [ -n "${PM2_NAME:-}" ]; then
        pm2 logs "$PM2_NAME" --lines 15 --nostream || true
    fi
    output_json "error" "Command failed: $BASH_COMMAND" 500
}
trap 'error_handler' ERR

# ---------------------------------------------------------------------
# STEP 1: Validate parameters
# ---------------------------------------------------------------------
CURRENT_STEP="Parameter Validation"
echo -e "🔎 [1/11] Validating input parameters..."

REQUIRED_VARS=(PROJECT_NAME REPO_URL BRANCH APP_TYPE PORT DOMAIN CF_ZONE_ID CF_API_TOKEN EC2_HOST_IP)
MISSING_VARS=()
for v in "${REQUIRED_VARS[@]}"; do
    if [ -z "${!v:-}" ]; then
        MISSING_VARS+=("--$(echo "$v" | tr '[:upper:]' '[:lower:]')")
    fi
done
if [ ${#MISSING_VARS[@]} -gt 0 ]; then
    echo -e "❌ Missing required parameters: ${MISSING_VARS[*]}"
    output_json "error" "Missing required parameters: ${MISSING_VARS[*]}" 400
fi

APP_TYPE_NORMALIZED=$(echo "$APP_TYPE" | tr '[:upper:]' '[:lower:]' | xargs)

case "$APP_TYPE_NORMALIZED" in
    express|nest)
        FULL_DOMAIN="api.${PROJECT_NAME}.${DOMAIN}"
        PM2_NAME="api.${PROJECT_NAME}"
        ;;
    next)
        FULL_DOMAIN="${PROJECT_NAME}.${DOMAIN}"
        PM2_NAME="${PROJECT_NAME}"
        ;;
    *)
        echo -e "❌ Unrecognized --type '${APP_TYPE}'. Must be one of: express, nest, next."
        output_json "error" "Unrecognized --type '${APP_TYPE}'" 400
        ;;
esac

echo -e "   ✅ Deploying '$PROJECT_NAME' (type: $APP_TYPE_NORMALIZED) → https://$FULL_DOMAIN (pm2: $PM2_NAME, port: $PORT)"

# ---------------------------------------------------------------------
# STEP 2: Check app exists — clone or pull in /var/www/
# ---------------------------------------------------------------------
CURRENT_STEP="Git Operations"
echo -e "📦 [2/11] Managing repository in /var/www/$PROJECT_NAME..."
run_sudo mkdir -p /var/www /var/log/nginx
run_sudo chown "$(id -un)":"$(id -gn)" /var/www 2>/dev/null || true
cd /var/www/ || output_json "error" "Cannot access /var/www/" 500

if [ -d "$PROJECT_NAME/.git" ]; then
    echo -e "   🔄 Repo exists, pulling latest '$BRANCH'..."
    run_sudo chown -R "$(id -un)":"$(id -gn)" "/var/www/$PROJECT_NAME" 2>/dev/null || true
    git config --global --add safe.directory "/var/www/$PROJECT_NAME" 2>/dev/null || true
    cd "$PROJECT_NAME"
    if ! git fetch origin "$BRANCH" 2>/tmp/devpilot-git.log; then
        if ! git_with_auth fetch origin "$BRANCH" 2>>/tmp/devpilot-git.log; then
            tail -n 30 /tmp/devpilot-git.log || true
            output_json "error" "Git fetch failed for branch '$BRANCH'" 500
        fi
    fi
    git checkout "$BRANCH" 2>/dev/null || git checkout -B "$BRANCH" "origin/$BRANCH"
    git reset --hard "origin/$BRANCH"
else
    echo -e "   🆕 Cloning repository '$REPO_URL' (branch: $BRANCH)..."
    if [ -d "$PROJECT_NAME" ]; then
        run_sudo rm -rf "$PROJECT_NAME"
    fi
    if ! git clone -b "$BRANCH" "$REPO_URL" "$PROJECT_NAME" 2>/tmp/devpilot-git.log; then
        rm -rf "$PROJECT_NAME" 2>/dev/null || true
        if ! git_with_auth clone -b "$BRANCH" "$REPO_URL" "$PROJECT_NAME" 2>>/tmp/devpilot-git.log; then
            tail -n 30 /tmp/devpilot-git.log || true
            output_json "error" "Git clone failed for '$REPO_URL' (branch '$BRANCH')" 500
        fi
    fi
    cd "$PROJECT_NAME"
fi
PROJECT_ROOT="/var/www/$PROJECT_NAME"

# ---------------------------------------------------------------------
# STEP 3: Navigate to the main app dir
# ---------------------------------------------------------------------
CURRENT_STEP="Directory Navigation"
echo -e "📂 [3/11] Locating application directory..."

if [ -n "${SUB_DIR:-}" ]; then
    APP_DIR="$PROJECT_ROOT/$SUB_DIR"
    if [ ! -f "$APP_DIR/package.json" ]; then
        echo -e "❌ No package.json found in provided --sub_dir '$SUB_DIR'."
        output_json "error" "No package.json found in --sub_dir '$SUB_DIR'" 400
    fi
else
    CANDIDATES=("." "app/server" "server" "api" "backend" "app" "src")
    APP_DIR=""
    for c in "${CANDIDATES[@]}"; do
        if [ -f "$PROJECT_ROOT/$c/package.json" ]; then
            APP_DIR="$PROJECT_ROOT/$c"
            SUB_DIR="$c"
            break
        fi
    done
    if [ -z "$APP_DIR" ]; then
        echo -e "❌ Could not auto-detect an app directory containing package.json."
        output_json "error" "Could not auto-detect app directory (no package.json found)" 400
    fi
fi

echo -e "   ✅ Using app directory: $APP_DIR (sub_dir: ${SUB_DIR:-.})"
cd "$APP_DIR" || output_json "error" "Failed to cd into $APP_DIR" 500

# ---------------------------------------------------------------------
# STEP 4: Write / update the .env file (merge, don't clobber)
# ---------------------------------------------------------------------
CURRENT_STEP="Environment Configuration"
echo -e "📝 [4/11] Writing/updating .env file..."

declare -A ENV_MAP
if [ -f ".env" ]; then
    while IFS='=' read -r key value; do
        [[ -z "$key" || "$key" == \#* ]] && continue
        ENV_MAP["$key"]="$value"
    done < ".env"
fi

ENV_MAP["PORT"]="$PORT"

ENV_CONTENT=""
if [ -n "$ENV_B64" ]; then
    ENV_CONTENT=$(printf '%s' "$ENV_B64" | base64 -d 2>/dev/null || true)
elif [ -n "$ENV_VARS" ]; then
    ENV_CONTENT=$(echo -e "$ENV_VARS")
fi

if [ -n "$ENV_CONTENT" ]; then
    while IFS= read -r line; do
        line="${line%$'\r'}"
        [[ -z "$line" || "$line" == \#* ]] && continue
        [[ "$line" != *=* ]] && continue
        key="${line%%=*}"
        value="${line#*=}"
        ENV_MAP["$key"]="$value"
    done <<< "$ENV_CONTENT"
fi

{
    for key in "${!ENV_MAP[@]}"; do
        printf '%s=%s\n' "$key" "${ENV_MAP[$key]}"
    done
} > .env

echo -e "   ✅ .env written with ${#ENV_MAP[@]} keys."

# ---------------------------------------------------------------------
# STEP 5: Install dependencies
# ---------------------------------------------------------------------
CURRENT_STEP="Dependency Installation"
echo -e "📦 [5/11] Installing dependencies..."
PKG_NORMALIZED=$(echo "${PACKAGE_MANAGER:-}" | tr '[:upper:]' '[:lower:]' | xargs)
if [ "$PKG_NORMALIZED" == "pnpm" ] || [ "$PKG_NORMALIZED" == "yarn" ] || [ "$PKG_NORMALIZED" == "npm" ] || [ "$PKG_NORMALIZED" == "bun" ]; then
    PKG="$PKG_NORMALIZED"
elif [ -f "pnpm-lock.yaml" ]; then
    PKG="pnpm"
elif [ -f "yarn.lock" ]; then
    PKG="yarn"
else
    PKG="npm"
fi

if ! command -v "$PKG" >/dev/null 2>&1; then
    if [ "$PKG" == "pnpm" ] || [ "$PKG" == "yarn" ]; then
        echo -e "   📦 Installing $PKG globally..."
        run_sudo npm install -g "$PKG" || output_json "error" "Failed to install package manager '$PKG'" 500
    else
        output_json "error" "Package manager '$PKG' is not installed on this host" 500
    fi
fi

INSTALL_LOG="/tmp/${PROJECT_NAME}-install.log"
export NODE_OPTIONS="--max-old-space-size=2048"
if ! $PKG install > "$INSTALL_LOG" 2>&1; then
    echo -e "❌ $PKG install failed. Last 40 lines:"
    tail -n 40 "$INSTALL_LOG"
    output_json "error" "$PKG install failed" 500
fi
echo -e "   ✅ Dependencies installed with $PKG."

# ---------------------------------------------------------------------
# STEP 6: Build the app — only when needed
# ---------------------------------------------------------------------
CURRENT_STEP="Build Process"
IS_TYPESCRIPT=false
[ -f "tsconfig.json" ] && IS_TYPESCRIPT=true

if [ "$APP_TYPE_NORMALIZED" == "next" ] || [ "$APP_TYPE_NORMALIZED" == "nest" ] || [ "$IS_TYPESCRIPT" == true ]; then
    echo -e "🏗️  [6/11] Building $APP_TYPE_NORMALIZED application (typescript: $IS_TYPESCRIPT)..."
    BUILD_OK=false
    if [ -n "$BUILD_SCRIPT" ] && [ "$BUILD_SCRIPT" != "n/a" ]; then
        if bash -c "$BUILD_SCRIPT" > build_log.txt 2>&1; then
            BUILD_OK=true
        fi
    fi
    if [ "$BUILD_OK" != true ]; then
        if $PKG run build > build_log.txt 2>&1; then
            BUILD_OK=true
        fi
    fi
    if [ "$BUILD_OK" != true ]; then
        echo -e "❌ Build failed. Last 40 lines of build_log.txt:"
        tail -n 40 build_log.txt
        output_json "error" "Application build failed" 500
    fi
    echo -e "   ✅ Build succeeded."
else
    echo -e "⏭️  [6/11] Skipping build step (plain JS app, no build required)."
fi

# ---------------------------------------------------------------------
# STEP 7: Run/restart as a PM2 service
# ---------------------------------------------------------------------
CURRENT_STEP="PM2 Deployment"
echo -e "♻️  [7/11] Starting/Restarting with PM2 as '$PM2_NAME'..."

if [ "$APP_TYPE_NORMALIZED" == "next" ]; then
    FINAL_RUN_CMD="$RUN_CMD -- -p $PORT"
else
    FINAL_RUN_CMD="$RUN_CMD"
fi

if pm2 show "$PM2_NAME" > /dev/null 2>&1; then
    echo -e "   🔄 Restarting existing process $PM2_NAME..."
    PORT="$PORT" pm2 restart "$PM2_NAME" --update-env
else
    echo -e "   ✨ Starting new process $PM2_NAME on port $PORT..."
    PORT="$PORT" pm2 start "$FINAL_RUN_CMD" --name "$PM2_NAME"
fi

pm2 save > /dev/null 2>&1 || true

# ---------------------------------------------------------------------
# STEP 8: Configure Nginx reverse proxy
# ---------------------------------------------------------------------
CURRENT_STEP="Nginx Proxy Configuration"
echo -e "⚙️  [8/11] Configuring Nginx Reverse Proxy ($FULL_DOMAIN → localhost:$PORT)..."
TMP_NGINX_CONF="/tmp/devpilot-nginx-${FULL_DOMAIN}.conf"
cat <<EOF > "$TMP_NGINX_CONF"
server {
    listen 80;
    server_name $FULL_DOMAIN;
    access_log /var/log/nginx/$FULL_DOMAIN.access.log;
    error_log /var/log/nginx/$FULL_DOMAIN.error.log;
    location / {
        proxy_pass http://localhost:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_cache_bypass \$http_upgrade;
        proxy_buffering off;
        proxy_read_timeout 600;
        proxy_send_timeout 600;
        gzip off;
    }
}
EOF
write_nginx_site "$FULL_DOMAIN" "$TMP_NGINX_CONF"
run_sudo nginx -t
run_sudo systemctl reload nginx

# ---------------------------------------------------------------------
# STEP 9: Create/validate Cloudflare DNS record + wait for propagation
# ---------------------------------------------------------------------
CURRENT_STEP="DNS Check/Creation"
echo -e "☁️  [9/11] Validating Cloudflare DNS for $FULL_DOMAIN → $EC2_HOST_IP..."

RESPONSE=$(curl -s -X GET \
  "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records?type=A&name=$FULL_DOMAIN" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  -H "Content-Type: application/json")

if [ "$(echo "$RESPONSE" | jq -r '.success')" != "true" ]; then
    echo "$RESPONSE" | jq
    output_json "error" "Cloudflare DNS lookup failed" 500
fi

CF_RECORD_ID=$(echo "$RESPONSE" | jq -r '.result[0].id // empty')
CF_RECORD_IP=$(echo "$RESPONSE" | jq -r '.result[0].content // empty')

if [ -z "$CF_RECORD_ID" ]; then
    echo -e "   🆕 Creating A record for $FULL_DOMAIN → $EC2_HOST_IP"
    CREATE_RESPONSE=$(curl -s -X POST \
      "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records" \
      -H "Authorization: Bearer $CF_API_TOKEN" \
      -H "Content-Type: application/json" \
      --data "$(jq -n \
        --arg name "$FULL_DOMAIN" \
        --arg ip "$EC2_HOST_IP" \
        '{type:"A", name:$name, content:$ip, ttl:60, proxied:false}')")

    if [ "$(echo "$CREATE_RESPONSE" | jq -r '.success')" != "true" ]; then
        echo "$CREATE_RESPONSE" | jq
        output_json "error" "Cloudflare DNS creation failed" 500
    fi
    echo -e "   ✅ DNS record created."
elif [ "$CF_RECORD_IP" != "$EC2_HOST_IP" ]; then
    echo -e "   🔁 Updating existing A record ($CF_RECORD_IP → $EC2_HOST_IP)"
    UPDATE_RESPONSE=$(curl -s -X PUT \
      "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records/$CF_RECORD_ID" \
      -H "Authorization: Bearer $CF_API_TOKEN" \
      -H "Content-Type: application/json" \
      --data "$(jq -n \
        --arg name "$FULL_DOMAIN" \
        --arg ip "$EC2_HOST_IP" \
        '{type:"A", name:$name, content:$ip, ttl:60, proxied:false}')")

    if [ "$(echo "$UPDATE_RESPONSE" | jq -r '.success')" != "true" ]; then
        echo "$UPDATE_RESPONSE" | jq
        output_json "error" "Cloudflare DNS update failed" 500
    fi
    echo -e "   ✅ DNS record updated."
else
    echo -e "   ✅ DNS record exists and is correct ($CF_RECORD_IP)"
fi

echo -e "⏳ [9.5/11] Waiting for DNS + HTTP validation readiness..."

MAX_RETRIES=30
SLEEP_SECONDS=10
COUNT=0
DNS_READY=false
HTTP_READY=false

while [ $COUNT -lt $MAX_RETRIES ]; do
    RESOLVED_IPS=$(resolve_dns_a_all "$FULL_DOMAIN")
    if echo "$RESOLVED_IPS" | grep -q "^${EC2_HOST_IP}$"; then
        DNS_READY=true
    else
        DNS_READY=false
    fi

    HTTP_CODE=$(curl --resolve "${FULL_DOMAIN}:80:127.0.0.1" -s -o /dev/null -w "%{http_code}" --max-time 10 "http://$FULL_DOMAIN" || echo "000")
    if [[ "$HTTP_CODE" =~ ^[234][0-9]{2}$ ]]; then
        HTTP_READY=true
    else
        HTTP_READY=false
    fi

    if [ "$DNS_READY" = true ] && [ "$HTTP_READY" = true ]; then
        echo -e "   ✨ DNS and HTTP are READY (HTTP $HTTP_CODE)"
        break
    fi

    echo -e "   ...waiting (dns=$DNS_READY http=$HTTP_READY code=$HTTP_CODE)"
    sleep $SLEEP_SECONDS
    COUNT=$((COUNT + 1))
done

if [ "$DNS_READY" != true ]; then
    output_json "error" "DNS did not propagate in time" 504
fi
if [ "$HTTP_READY" != true ]; then
    output_json "error" "HTTP not reachable for ACME challenge (last code: ${HTTP_CODE:-000})" 504
fi

# ---------------------------------------------------------------------
# STEP 10: Issue SSL certificate
# ---------------------------------------------------------------------
CURRENT_STEP="SSL Setup"
echo -e "🔒 [10/11] Securing with SSL..."
if is_private_ip "$EC2_HOST_IP"; then
    echo -e "   ℹ️  Private/LAN IP ($EC2_HOST_IP) detected — using Cloudflare DNS-01 challenge (HTTP-01 requires a public IP)."
    issue_ssl_dns01_server
else
    if ! run_sudo certbot --nginx -d "$FULL_DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --reinstall; then
        echo -e "   ⚠️  HTTP-01 challenge failed; falling back to Cloudflare DNS-01 challenge..."
        issue_ssl_dns01_server
    fi
fi

# ---------------------------------------------------------------------
# STEP 11: Health check
# ---------------------------------------------------------------------
CURRENT_STEP="Health Check"
echo -e "🔍 [11/11] Verifying service at https://$FULL_DOMAIN..."
sleep 3
FINAL_STATUS=$(curl --resolve "${FULL_DOMAIN}:443:127.0.0.1" -o /dev/null -s -w "%{http_code}" --max-time 15 "https://$FULL_DOMAIN" || echo "000")

if [[ "$FINAL_STATUS" =~ ^[234][0-9]{2}$ ]]; then
    echo -e "✅ Server is UP and Running! (HTTP $FINAL_STATUS)"
    CURRENT_STEP="None"
    output_json "success" "Server deployment successful" "$FINAL_STATUS"
else
    output_json "error" "App unreachable or errored (HTTP $FINAL_STATUS)" "$FINAL_STATUS"
fi
