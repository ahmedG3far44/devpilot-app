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
    if [ -n "${GIT_TOKEN:-}" ]; then
        local auth_b64
        auth_b64=$(printf 'x-access-token:%s' "$GIT_TOKEN" | base64 | tr -d '\n')
        git -c "http.extraHeader=AUTHORIZATION: basic ${auth_b64}" "$@"
    else
        git "$@"
    fi
}

nginx_site_exists() {
    local domain="$1"
    [ -f "/etc/nginx/sites-available/$domain" ] || [ -f "/etc/nginx/conf.d/${domain}.conf" ]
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

# --- Parse arguments ---
while [[ $# -gt 0 ]]; do
    case "$1" in
        --project)         PROJECT_NAME="$2";    shift 2 ;;
        --type)            APP_TYPE="$2";        shift 2 ;;
        --branch)          BRANCH="$2";          shift 2 ;;
        --package_manager) PACKAGE_MANAGER="$2"; shift 2 ;;
        --sub_dir)         SUB_DIR="$2";         shift 2 ;;
        --run_script)      RUN_SCRIPT="$2";      shift 2 ;;
        --build_script)    BUILD_SCRIPT="$2";    shift 2 ;;
        --typescript)      TYPESCRIPT="$2";      shift 2 ;;
        --port)            PORT="$2";            shift 2 ;;
        --env)             ENV_B64="$2";         shift 2 ;;
        --domain)          DOMAIN="$2";          shift 2 ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

PROJECT_NAME=${PROJECT_NAME:-}
APP_TYPE=${APP_TYPE:-}
BRANCH=${BRANCH:-main}
PACKAGE_MANAGER=${PACKAGE_MANAGER:-npm}
SUB_DIR=${SUB_DIR:-"."}
RUN_SCRIPT=${RUN_SCRIPT:-"npm run start"}
BUILD_SCRIPT=${BUILD_SCRIPT:-"npm run build"}
TYPESCRIPT=${TYPESCRIPT:-false}
DOMAIN=${DOMAIN:-stacktest.space}
ENV_B64=${ENV_B64:-}

if [[ -z "$PROJECT_NAME" || -z "$APP_TYPE" ]]; then
    echo "❌ Missing required parameters: --project and --type"
    exit 1
fi

PROJECT_NAME_LOWER=$(echo "$PROJECT_NAME" | tr '[:upper:]' '[:lower:]' | xargs)
APP_TYPE_NORMALIZED=$(echo "$APP_TYPE" | tr '[:upper:]' '[:lower:]' | xargs)
PACKAGE_MANAGER_LOWER=$(echo "$PACKAGE_MANAGER" | tr '[:upper:]' '[:lower:]' | xargs)

# ---------------------------------------------------------------------
# STEP 1: Determine naming + app kind
# ---------------------------------------------------------------------
case "$APP_TYPE_NORMALIZED" in
    express|nest)
        IS_SERVER=true
        PM2_NAME="api.${PROJECT_NAME_LOWER}"
        FULL_DOMAIN="api.${PROJECT_NAME_LOWER}.${DOMAIN}"
        ;;
    next)
        IS_SERVER=true
        PM2_NAME="${PROJECT_NAME_LOWER}"
        FULL_DOMAIN="${PROJECT_NAME_LOWER}.${DOMAIN}"
        ;;
    react|static)
        IS_SERVER=false
        PM2_NAME=""
        FULL_DOMAIN="${PROJECT_NAME_LOWER}.${DOMAIN}"
        ;;
    *)
        echo "❌ Unsupported --type '${APP_TYPE_NORMALIZED}'"
        exit 1
        ;;
esac

BASE_DIR="/var/www/${PROJECT_NAME_LOWER}"
APP_DIR="${BASE_DIR}/${SUB_DIR#./}"
WEB_ROOT="$BASE_DIR"

echo "🚀 Redeploying '$PROJECT_NAME_LOWER' → https://$FULL_DOMAIN (pm2: ${PM2_NAME:-none}, port: ${PORT:-n/a})"

# ---------------------------------------------------------------------
# STEP 2: Check directory & pull latest changes
# ---------------------------------------------------------------------
if [ ! -d "$BASE_DIR/.git" ]; then
    echo "❌ Directory $BASE_DIR/.git not found. Run a full deploy first."
    exit 1
fi

echo "📥 Pulling latest changes from origin/$BRANCH..."
run_sudo chown -R "$(id -un)":"$(id -gn)" "$BASE_DIR" 2>/dev/null || true
git config --global --add safe.directory "$BASE_DIR" 2>/dev/null || true
cd "$BASE_DIR"
if ! git fetch origin "$BRANCH" 2>/tmp/devpilot-git.log; then
    if ! git_with_auth fetch origin "$BRANCH" 2>>/tmp/devpilot-git.log; then
        tail -n 30 /tmp/devpilot-git.log || true
        echo "❌ Git fetch failed for branch '$BRANCH'."
        exit 1
    fi
fi
git checkout "$BRANCH" 2>/dev/null || git checkout -B "$BRANCH" "origin/$BRANCH"
git reset --hard "origin/$BRANCH"

if [ ! -d "$APP_DIR" ]; then
    echo "❌ App directory $APP_DIR not found in project."
    exit 1
fi
cd "$APP_DIR"

# ---------------------------------------------------------------------
# STEP 3: Write / update .env
# ---------------------------------------------------------------------
ENV_CONTENT=""
if [ -n "$ENV_B64" ]; then
    ENV_CONTENT=$(printf '%s' "$ENV_B64" | base64 -d 2>/dev/null || true)
fi

if [ "$IS_SERVER" = true ]; then
    echo "📝 Updating .env with PORT=${PORT:-3000}..."
    printf 'PORT=%s\n' "${PORT:-3000}" > .env
    if [ -n "$ENV_CONTENT" ]; then
        printf '%s\n' "$ENV_CONTENT" >> .env
    fi
else
    if [ -n "$ENV_CONTENT" ]; then
        echo "📝 Updating .env..."
        printf '%s\n' "$ENV_CONTENT" > .env
    else
        echo "⏩ No environment variables provided. Skipping .env..."
    fi
fi

# ---------------------------------------------------------------------
# STEP 4: Install dependencies
# ---------------------------------------------------------------------
if [ "$APP_TYPE_NORMALIZED" != "static" ]; then
    echo "🛠️  Installing dependencies ($PACKAGE_MANAGER_LOWER)..."
    export NODE_OPTIONS="--max-old-space-size=2048"

    case "$PACKAGE_MANAGER_LOWER" in
        pnpm) PKG="pnpm" ;;
        yarn) PKG="yarn" ;;
        bun)  PKG="bun" ;;
        *)    PKG="npm" ;;
    esac

    if ! command -v "$PKG" >/dev/null 2>&1; then
        if [ "$PKG" == "pnpm" ] || [ "$PKG" == "yarn" ]; then
            run_sudo npm install -g "$PKG"
        else
            echo "❌ Package manager '$PKG' is not installed on this host."
            exit 1
        fi
    fi

    if [ "$PKG" == "npm" ] && [ -f "package-lock.json" ]; then
        INSTALL_CMD="npm ci"
    else
        INSTALL_CMD="$PKG install"
    fi

    if ! $INSTALL_CMD; then
        if [ "$INSTALL_CMD" == "npm ci" ]; then
            npm install
        else
            echo "❌ $INSTALL_CMD failed."
            exit 1
        fi
    fi
fi

# ---------------------------------------------------------------------
# STEP 5: Build (react / next / nest or TypeScript)
# ---------------------------------------------------------------------
NEEDS_BUILD=false
case "$APP_TYPE_NORMALIZED" in
    react|next|nest) NEEDS_BUILD=true ;;
    *) [[ "$TYPESCRIPT" == "true" ]] && NEEDS_BUILD=true ;;
esac

if [ "$NEEDS_BUILD" = true ] && [ "$APP_TYPE_NORMALIZED" != "static" ]; then
    if [ -n "$BUILD_SCRIPT" ] && [ "$BUILD_SCRIPT" != "n/a" ]; then
        echo "🏗️  Building app ($BUILD_SCRIPT)..."
        if ! bash -c "$BUILD_SCRIPT"; then
            if ! $PKG run build; then
                echo "❌ Build failed (${BUILD_SCRIPT})."
                exit 1
            fi
        fi
    else
        echo "🏗️  Building app ($PKG run build)..."
        if ! $PKG run build; then
            echo "❌ Build failed."
            exit 1
        fi
    fi
else
    echo "⏩ No build step required for '$APP_TYPE_NORMALIZED'."
fi

# ---------------------------------------------------------------------
# STEP 6: react/static — verify build output & ensure Nginx config
# ---------------------------------------------------------------------
if [ "$IS_SERVER" = false ]; then
    if [ "$APP_TYPE_NORMALIZED" == "react" ]; then
        if [ -d "dist" ]; then
            BUILD_PATH="$(pwd)/dist"
        elif [ -d "build" ]; then
            BUILD_PATH="$(pwd)/build"
        elif [ -d "out" ]; then
            BUILD_PATH="$(pwd)/out"
        else
            echo "❌ Build succeeded but neither 'dist/', 'build/', nor 'out/' was produced."
            exit 1
        fi
        echo "📦 Build output ready at $BUILD_PATH"
    else
        BUILD_PATH="$(pwd)"
        echo "📄 Static app — files served from $BUILD_PATH."
    fi

    run_sudo chmod -R o+rX "$BASE_DIR" 2>/dev/null || true

    if ! nginx_site_exists "$FULL_DOMAIN"; then
        echo "⚙️ Creating Nginx config for $FULL_DOMAIN..."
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
        run_sudo nginx -t && run_sudo systemctl reload nginx
    else
        echo "⏩ Nginx config already exists for $FULL_DOMAIN."
    fi
fi

# ---------------------------------------------------------------------
# STEP 7: express/nest/next — ensure Nginx reverse proxy (don't clobber SSL)
# ---------------------------------------------------------------------
if [ "$IS_SERVER" = true ]; then
    if [ -z "${PORT:-}" ]; then
        echo "❌ --port is required for server apps."
        exit 1
    fi

    if ! nginx_site_exists "$FULL_DOMAIN"; then
        echo "⚙️ Creating Nginx proxy to port $PORT..."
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
        run_sudo nginx -t && run_sudo systemctl reload nginx
    else
        echo "⏩ Nginx config already exists for $FULL_DOMAIN (preserving SSL configuration)."
    fi
fi

# ---------------------------------------------------------------------
# STEP 8: Restart PM2 service
# ---------------------------------------------------------------------
if [ "$IS_SERVER" = true ]; then
    echo "♻️ Restarting PM2 process '$PM2_NAME'..."
    if pm2 show "$PM2_NAME" > /dev/null 2>&1; then
        PORT="$PORT" pm2 restart "$PM2_NAME" --update-env
    else
        if [ "$APP_TYPE_NORMALIZED" == "next" ]; then
            START_CMD="${RUN_SCRIPT} -- -p $PORT"
        else
            START_CMD="$RUN_SCRIPT"
        fi
        PORT="$PORT" pm2 start "$START_CMD" --name "$PM2_NAME"
    fi
    pm2 save > /dev/null 2>&1 || true
fi

echo "✅ Redeploy successful on https://$FULL_DOMAIN (Port: ${PORT:-static})"
