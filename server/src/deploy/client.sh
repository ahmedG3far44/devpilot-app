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

resolve_dns_a() {
    local domain="$1"
    local ip=""
    if command -v dig >/dev/null 2>&1; then
        ip=$(dig @8.8.8.8 "$domain" A +short 2>/dev/null | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' | head -n1 || true)
    fi
    if [ -z "$ip" ] && command -v nslookup >/dev/null 2>&1; then
        ip=$(nslookup -type=A "$domain" 8.8.8.8 2>/dev/null | awk '/^Address: /{addr=$2} END{print addr}' || true)
    fi
    if [ -z "$ip" ]; then
        ip=$(curl -fsS "https://dns.google/resolve?name=${domain}&type=A" 2>/dev/null | jq -r '.Answer[]? | select(.type==1) | .data' 2>/dev/null | head -n1 || true)
    fi
    if [ -z "$ip" ] && command -v getent >/dev/null 2>&1; then
        ip=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR==1{print $1}' || true)
    fi
    printf '%s' "$ip"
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

issue_ssl_dns01_client() {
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
        echo -e "   ⚙️  Configuring Nginx HTTPS block directly..."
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
    root $BUILD_PATH;
    index index.html;
    location / { try_files \$uri \$uri/ /index.html; }
}
EOF
        write_nginx_site "$FULL_DOMAIN" "$tmp_ssl_conf"
        run_sudo nginx -t
        run_sudo systemctl reload nginx
    fi
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --project)
            PROJECT_NAME="$2"
            shift 2
            ;;
        --git_url)
            REPO_URL="$2"
            shift 2
            ;;
        --branch)
            BRANCH="$2"
            shift 2
            ;;
        --type)
            APP_TYPE="$2"
            shift 2
            ;;
        --sub_dir)
            SUB_DIR="$2"
            shift 2
            ;;
        --package_manager)
            PACKAGE_MANAGER="$2"
            shift 2
            ;;
        --build_script)
            BUILD_SCRIPT="$2"
            shift 2
            ;;
        --env)
            ENV_VARS="$2"
            shift 2
            ;;
        --env_b64)
            ENV_B64="$2"
            shift 2
            ;;
        --domain)
            DOMAIN="$2"
            shift 2
            ;;
        --cf_zone_id)
            CF_ZONE_ID="$2"
            shift 2
            ;;
        --cf_token)
            CF_API_TOKEN="$2"
            shift 2
            ;;
        --host_ip)
            EC2_HOST_IP="$2"
            shift 2
            ;;
        --email)
            EMAIL="$2"
            shift 2
            ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

PROJECT_NAME=${PROJECT_NAME:-""}
REPO_URL=${REPO_URL:-""}
BRANCH=${BRANCH:-"main"}
APP_TYPE=${APP_TYPE:-"static"}
SUB_DIR=${SUB_DIR:-"."}
PACKAGE_MANAGER=${PACKAGE_MANAGER:-""}
BUILD_SCRIPT=${BUILD_SCRIPT:-""}
ENV_VARS=${ENV_VARS:-""}
ENV_B64=${ENV_B64:-""}
DOMAIN=${DOMAIN:-""}
CF_ZONE_ID=${CF_ZONE_ID:-""}
CF_API_TOKEN=${CF_API_TOKEN:-""}
EC2_HOST_IP=${EC2_HOST_IP:-""}
EMAIL=${EMAIL:-"prodpilot@localhost"}

FULL_DOMAIN="${PROJECT_NAME}.${DOMAIN}"
WEB_ROOT="/var/www/${PROJECT_NAME}"
CURRENT_STEP="Initialization"

output_json() {
    local status=$1
    local message=$2
    local http_code=${3:-0}

    echo -e "\n------------------------------------------"
    echo -e "📊 FINAL DEPLOYMENT REPORT"
    echo -e "------------------------------------------"
    jq -n \
        --arg project "$PROJECT_NAME" \
        --arg status "$status" \
        --arg url "https://$FULL_DOMAIN" \
        --argjson status_code "$http_code" \
        --arg error_step "$CURRENT_STEP" \
        --arg message "$message" \
        '{project: $project, status: $status, url: $url, status_code: $status_code, error_step: $error_step, message: $message}'
    exit $([ "$status" == "success" ] && echo 0 || echo 1)
}

error_handler() {
    echo -e "\n❌ [ERROR] Failed at step: $CURRENT_STEP"
    output_json "error" "Command failed: $BASH_COMMAND" 500
}
trap 'error_handler' ERR

# --- DEPLOYMENT STEPS ---

echo -e "🚀 [1/11] Starting deployment for $FULL_DOMAIN..."

CURRENT_STEP="Parameter Validation"
for required in PROJECT_NAME REPO_URL BRANCH DOMAIN CF_ZONE_ID CF_API_TOKEN EC2_HOST_IP; do
    if [ -z "${!required:-}" ]; then
        output_json "error" "Missing required parameter: $required" 400
    fi
done

CURRENT_STEP="Git Operations"
run_sudo mkdir -p /var/www /var/log/nginx
run_sudo chown "$(id -un)":"$(id -gn)" /var/www 2>/dev/null || true
cd /var/www/ || output_json "error" "Cannot access /var/www/" 500

if [ -d "$PROJECT_NAME/.git" ]; then
    echo -e "    🔄 Project exists. Pulling latest '$BRANCH'..."
    run_sudo chown -R "$(id -un)":"$(id -gn)" "/var/www/$PROJECT_NAME" 2>/dev/null || true
    git config --global --add safe.directory "/var/www/$PROJECT_NAME" 2>/dev/null || true
    cd "$PROJECT_NAME" || exit 1
    if ! git fetch origin "$BRANCH" 2>/tmp/devpilot-git.log; then
        if ! git_with_auth fetch origin "$BRANCH" 2>>/tmp/devpilot-git.log; then
            tail -n 30 /tmp/devpilot-git.log || true
            output_json "error" "Git fetch failed for branch '$BRANCH'" 500
        fi
    fi
    git checkout "$BRANCH" 2>/dev/null || git checkout -B "$BRANCH" "origin/$BRANCH"
    git reset --hard "origin/$BRANCH"
else
    echo -e "    📥 Cloning '$REPO_URL' (branch: $BRANCH)..."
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
    cd "$PROJECT_NAME" || exit 1
fi

CURRENT_STEP="Directory Navigation"
if [ -d "$SUB_DIR" ]; then
    cd "$SUB_DIR"
else
    output_json "error" "Sub-directory $SUB_DIR not found in project" 404
fi

CURRENT_STEP="Environment Configuration"
ENV_CONTENT=""
if [ -n "$ENV_B64" ]; then
    ENV_CONTENT=$(printf '%s' "$ENV_B64" | base64 -d 2>/dev/null || true)
elif [ -n "$ENV_VARS" ]; then
    ENV_CONTENT=$(echo -e "$ENV_VARS")
fi

if [ -n "$ENV_CONTENT" ]; then
    echo -e "📝 [4/11] Writing environment variables to .env..."
    printf '%s\n' "$ENV_CONTENT" > .env
else
    echo -e "⏩ [4/11] No .env variables provided. Skipping..."
fi

CURRENT_STEP="Build Process"
APP_TYPE_NORMALIZED=$(echo "${APP_TYPE:-}" | tr '[:upper:]' '[:lower:]' | xargs)
PKG_NORMALIZED=$(echo "${PACKAGE_MANAGER:-}" | tr '[:upper:]' '[:lower:]' | xargs)

case "$APP_TYPE_NORMALIZED" in
    react)
    echo -e "⚛️ [5/11] React app detected. Detecting package manager..."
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

    BUILD_LOG="/tmp/${PROJECT_NAME}-build.log"
    : > "$BUILD_LOG"
    export NODE_OPTIONS="--max-old-space-size=2048"

    echo -e "   🛠️  Using $PKG to install dependencies..."
    CURRENT_STEP="Dependency Install"
    if [ "$PKG" == "npm" ] && [ -f "package-lock.json" ]; then
        INSTALL_CMD="npm ci"
    else
        INSTALL_CMD="$PKG install"
    fi

    if ! $INSTALL_CMD >> "$BUILD_LOG" 2>&1; then
        if [ "$INSTALL_CMD" == "npm ci" ]; then
            echo -e "   ⚠️  npm ci failed, retrying with npm install..."
            if ! npm install >> "$BUILD_LOG" 2>&1; then
                echo -e "   ❌ Install failed. Last 40 lines of log:"
                tail -n 40 "$BUILD_LOG"
                output_json "error" "Dependency install failed - see $BUILD_LOG on host for full output" 500
            fi
        else
            echo -e "   ❌ Install failed. Last 40 lines of log:"
            tail -n 40 "$BUILD_LOG"
            output_json "error" "$INSTALL_CMD failed - see $BUILD_LOG on host for full output" 500
        fi
    fi

    echo -e "   🛠️  Running build..."
    CURRENT_STEP="React Build"
    BUILD_OK=false
    if [ -n "$BUILD_SCRIPT" ] && [ "$BUILD_SCRIPT" != "n/a" ]; then
        if bash -c "$BUILD_SCRIPT" >> "$BUILD_LOG" 2>&1; then
            BUILD_OK=true
        fi
    fi
    if [ "$BUILD_OK" != true ]; then
        if $PKG run build >> "$BUILD_LOG" 2>&1; then
            BUILD_OK=true
        fi
    fi
    if [ "$BUILD_OK" != true ]; then
        echo -e "   ❌ Build failed. Last 40 lines of log:"
        tail -n 40 "$BUILD_LOG"
        output_json "error" "Build failed - see $BUILD_LOG on host for full output" 500
    fi

    CURRENT_STEP="Build Output Verification"
    if [ -d "dist" ]; then
        BUILD_PATH="$(pwd)/dist"
    elif [ -d "build" ]; then
        BUILD_PATH="$(pwd)/build"
    elif [ -d "out" ]; then
        BUILD_PATH="$(pwd)/out"
    else
        echo -e "   ❌ Build succeeded but neither 'dist/', 'build/', nor 'out/' was produced."
        echo -e "   👉 Check your bundler's outDir config (e.g. vite.config.ts) and rerun."
        output_json "error" "Build output directory not found (checked dist/, build/, out/)" 500
    fi
    echo -e "   ✅ Build output verified at $BUILD_PATH"
    ;;

    static)
    echo -e "📄 [5/11] Static app detected. Skipping install/build..."
    BUILD_PATH="$(pwd)"
    ;;

    *)
    echo -e "   ⚠️  Unrecognized --type '${APP_TYPE:-<empty>}'. Treating as static (no install/build will run)."
    echo -e "   👉 Pass --type react explicitly if this app needs a build step."
    BUILD_PATH="$(pwd)"
    ;;
esac

CURRENT_STEP="Cloudflare Zone Status Check"
echo -e "☁️  [6/11] Verifying Cloudflare zone is active..."

ZONE_RESPONSE=$(curl -s -X GET \
  "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  -H "Content-Type: application/json")

ZONE_SUCCESS=$(echo "$ZONE_RESPONSE" | jq -r '.success')
if [ "$ZONE_SUCCESS" != "true" ]; then
    echo "$ZONE_RESPONSE" | jq
    output_json "error" "Cloudflare zone lookup failed" 500
fi

ZONE_STATUS=$(echo "$ZONE_RESPONSE" | jq -r '.result.status // "unknown"')
if [ "$ZONE_STATUS" != "active" ]; then
    echo -e "   ⚠️  Zone status is '$ZONE_STATUS', not 'active'. Nameservers likely aren't pointed at Cloudflare yet."
    output_json "error" "Cloudflare zone is not active (status: $ZONE_STATUS)" 409
fi
echo -e "   ✅ Zone '$CF_ZONE_ID' is active."

CURRENT_STEP="DNS Record Creation"
echo -e "☁️  [7/11] Checking Cloudflare DNS for $FULL_DOMAIN → $EC2_HOST_IP..."

RESPONSE=$(curl -s -X GET \
  "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records?type=A&name=$FULL_DOMAIN" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  -H "Content-Type: application/json")

CF_SUCCESS=$(echo "$RESPONSE" | jq -r '.success')

if [ "$CF_SUCCESS" != "true" ]; then
    echo "$RESPONSE" | jq
    output_json "error" "Cloudflare DNS fetch failed" 500
fi

CF_RECORD_ID=$(echo "$RESPONSE" | jq -r '.result[0].id // empty')

if [ -z "$CF_RECORD_ID" ]; then
    echo -e "   🆕 No A record found. Creating DNS record..."

    CREATE_RESPONSE=$(curl -s -X POST \
      "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records" \
      -H "Authorization: Bearer $CF_API_TOKEN" \
      -H "Content-Type: application/json" \
      --data "$(jq -n \
        --arg name "$FULL_DOMAIN" \
        --arg ip "$EC2_HOST_IP" \
        '{type:"A", name:$name, content:$ip, ttl:60, proxied:false}')")

    CREATE_SUCCESS=$(echo "$CREATE_RESPONSE" | jq -r '.success')

    if [ "$CREATE_SUCCESS" != "true" ]; then
        echo "$CREATE_RESPONSE" | jq
        output_json "error" "Cloudflare DNS creation failed" 500
    fi

    CF_RECORD_ID=$(echo "$CREATE_RESPONSE" | jq -r '.result.id // empty')
    echo -e "   ✅ DNS record created successfully (id: $CF_RECORD_ID)."
else
    echo -e "   ✅ DNS A record already exists (id: $CF_RECORD_ID)."
    EXISTING_IP=$(echo "$RESPONSE" | jq -r '.result[0].content // empty')
    if [ "$EXISTING_IP" != "$EC2_HOST_IP" ]; then
        echo -e "   🔧 Existing record points to $EXISTING_IP, updating to $EC2_HOST_IP..."
        UPDATE_RESPONSE=$(curl -s -X PUT \
          "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records/$CF_RECORD_ID" \
          -H "Authorization: Bearer $CF_API_TOKEN" \
          -H "Content-Type: application/json" \
          --data "$(jq -n \
            --arg name "$FULL_DOMAIN" \
            --arg ip "$EC2_HOST_IP" \
            '{type:"A", name:$name, content:$ip, ttl:60, proxied:false}')")
        UPDATE_SUCCESS=$(echo "$UPDATE_RESPONSE" | jq -r '.success')
        if [ "$UPDATE_SUCCESS" != "true" ]; then
            echo "$UPDATE_RESPONSE" | jq
            output_json "error" "Cloudflare DNS update failed" 500
        fi
        echo -e "   ✅ DNS record updated."
    fi
fi

CURRENT_STEP="DNS Record Activation Check (Cloudflare)"
echo -e "⏳ [7.5/11] Confirming Cloudflare has the record active..."

CF_MAX_RETRIES=12
CF_COUNT=0
CF_RECORD_ACTIVE=false

while [ $CF_COUNT -lt $CF_MAX_RETRIES ]; do
    RECORD_RESPONSE=$(curl -s -X GET \
      "https://api.cloudflare.com/client/v4/zones/$CF_ZONE_ID/dns_records/$CF_RECORD_ID" \
      -H "Authorization: Bearer $CF_API_TOKEN" \
      -H "Content-Type: application/json")

    RECORD_SUCCESS=$(echo "$RECORD_RESPONSE" | jq -r '.success')
    RECORD_CONTENT=$(echo "$RECORD_RESPONSE" | jq -r '.result.content // empty')
    RECORD_LOCKED=$(echo "$RECORD_RESPONSE" | jq -r '.result.locked // false')

    if [ "$RECORD_SUCCESS" == "true" ] && [ "$RECORD_CONTENT" == "$EC2_HOST_IP" ] && [ "$RECORD_LOCKED" == "false" ]; then
        echo -e "   ✨ Cloudflare record confirmed active: $FULL_DOMAIN → $RECORD_CONTENT"
        CF_RECORD_ACTIVE=true
        break
    fi

    echo -e "   ...waiting on Cloudflare (content: ${RECORD_CONTENT:-none}, locked: ${RECORD_LOCKED:-unknown})"
    sleep 5
    CF_COUNT=$((CF_COUNT + 1))
done

if [ "$CF_RECORD_ACTIVE" != "true" ]; then
    output_json "error" "Cloudflare DNS record did not confirm active in time" 504
fi

# --- WAIT FOR EXTERNAL DNS PROPAGATION ---
CURRENT_STEP="DNS Propagation"
echo -e "⏳ [8/11] Waiting for DNS propagation..."
MAX_RETRIES=18
COUNT=0
RESOLVED_IP=""

while [ $COUNT -lt $MAX_RETRIES ]; do
    RESOLVED_IP=$(resolve_dns_a "$FULL_DOMAIN")

    if [ "$RESOLVED_IP" == "$EC2_HOST_IP" ]; then
        echo -e "   ✨ DNS ACTIVE: $FULL_DOMAIN → $EC2_HOST_IP"
        break
    fi

    echo -e "   ...waiting (got: ${RESOLVED_IP:-none}, expected: $EC2_HOST_IP)"
    sleep 10
    COUNT=$((COUNT + 1))
done

if [ "$RESOLVED_IP" != "$EC2_HOST_IP" ]; then
    output_json "error" "DNS propagation timeout (got: ${RESOLVED_IP:-none}, expected: $EC2_HOST_IP)" 504
fi

CURRENT_STEP="Nginx Configuration"
echo -e "⚙️ [9/11] Configuring Nginx..."
TMP_NGINX_CONF="/tmp/devpilot-nginx-${FULL_DOMAIN}.conf"

cat <<EOF > "$TMP_NGINX_CONF"
server {
    listen 80;
    server_name $FULL_DOMAIN;
    access_log /var/log/nginx/$FULL_DOMAIN.access.log;
    error_log /var/log/nginx/$FULL_DOMAIN.error.log;
    root $BUILD_PATH;
    index index.html;
    location / { try_files \$uri \$uri/ /index.html; }
}
EOF

write_nginx_site "$FULL_DOMAIN" "$TMP_NGINX_CONF"
run_sudo chmod -R o+rX "$WEB_ROOT" 2>/dev/null || true
run_sudo nginx -t
run_sudo systemctl reload nginx

CURRENT_STEP="SSL Setup"
echo -e "🔒 [10/11] Securing with Let's Encrypt SSL..."
sleep 3
if is_private_ip "$EC2_HOST_IP"; then
    echo -e "   ℹ️  Private/LAN IP ($EC2_HOST_IP) detected — using Cloudflare DNS-01 challenge (HTTP-01 requires a public IP)."
    issue_ssl_dns01_client
else
    if ! run_sudo certbot --nginx -d "$FULL_DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --reinstall; then
        echo -e "   ⚠️  HTTP-01 challenge failed; falling back to Cloudflare DNS-01 challenge..."
        issue_ssl_dns01_client
    fi
fi

CURRENT_STEP="Health Check"
echo -e "🔍 [11/11] Running health check on https://$FULL_DOMAIN..."
sleep 2
FINAL_STATUS=$(curl --resolve "${FULL_DOMAIN}:443:127.0.0.1" -o /dev/null -s -w "%{http_code}" --max-time 15 "https://$FULL_DOMAIN" || echo "000")

if [ "$FINAL_STATUS" == "200" ] || [ "$FINAL_STATUS" == "301" ] || [ "$FINAL_STATUS" == "302" ] || [ "$FINAL_STATUS" == "304" ]; then
    echo -e "✅ [11/11] Health check passed!"
    output_json "success" "Deployment completed successfully" "$FINAL_STATUS"
else
    output_json "error" "Health check failed (HTTP $FINAL_STATUS)" "$FINAL_STATUS"
fi
