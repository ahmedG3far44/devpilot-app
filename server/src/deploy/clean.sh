#!/usr/bin/env bash

set -Eeuo pipefail

# Usage: ./clean.sh [project_name] [app_type] [domain]

SUDO_PASS=""
if [ -n "${DEVPILOT_SUDO_PASS_B64:-}" ]; then
    SUDO_PASS=$(printf '%s' "$DEVPILOT_SUDO_PASS_B64" | base64 -d 2>/dev/null || true)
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

PROJECT_NAME=$(echo "${1:-}" | tr '[:upper:]' '[:lower:]' | xargs)
APP_TYPE=$(echo "${2:-}" | tr '[:upper:]' '[:lower:]' | xargs)
DOMAIN=${3:-"stacktest.space"}

WEB_ROOT="/var/www"
NGINX_AVAILABLE="/etc/nginx/sites-available"
NGINX_ENABLED="/etc/nginx/sites-enabled"
NGINX_CONFD="/etc/nginx/conf.d"

if [[ -z "$PROJECT_NAME" || -z "$APP_TYPE" || -z "$DOMAIN" ]]; then
    echo "Usage: $0 [project_name] [app_type] [domain]"
    exit 1
fi

echo "--- Starting cleanup for project: $PROJECT_NAME ($APP_TYPE) ---"

if [[ "$APP_TYPE" == "express" || "$APP_TYPE" == "nest" ]]; then
    PM2_NAME="api.$PROJECT_NAME"
    CONF_FILE="api.$PROJECT_NAME.$DOMAIN"
elif [[ "$APP_TYPE" == "next" ]]; then
    PM2_NAME="$PROJECT_NAME"
    CONF_FILE="$PROJECT_NAME.$DOMAIN"
else
    PM2_NAME=""
    CONF_FILE="$PROJECT_NAME.$DOMAIN"
fi

if [ -n "$PM2_NAME" ] && command -v pm2 >/dev/null 2>&1; then
    echo "Stopping and deleting PM2 process: $PM2_NAME"
    pm2 delete "$PM2_NAME" 2>/dev/null || echo "PM2 process not found, skipping..."
    pm2 save 2>/dev/null || true
fi

echo "Removing Nginx configs for: $CONF_FILE"
run_sudo rm -rf "$NGINX_ENABLED/$CONF_FILE" "$NGINX_AVAILABLE/$CONF_FILE" "$NGINX_CONFD/${CONF_FILE}.conf"

TARGET_DIR="$WEB_ROOT/$PROJECT_NAME"
if [ -d "$TARGET_DIR" ]; then
    echo "Deleting files in $TARGET_DIR"
    run_sudo rm -rf "$TARGET_DIR"
else
    echo "Directory $TARGET_DIR not found, skipping..."
fi

echo "Reloading Nginx configuration..."
run_sudo nginx -t && run_sudo systemctl reload nginx || true

echo "--- Cleanup Complete ---"
