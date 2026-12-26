#!/usr/bin/env bash

# Called from the app directory. The deploy scripts supply run_sudo and
# write_nginx_site so both launch paths can share the same port and proxy setup.
start_server_runtime() {
    local preferred_port="$1" run_command="$2"
    local lock_file="/run/prodpilot-server-ports.lock"
    local lock_fd listeners nginx_config candidate attempt ready=false
    local -A occupied=()

    # This lock lives on the target host and is shared by all SSH accounts.
    run_sudo touch "$lock_file"
    run_sudo chmod 644 "$lock_file"
    exec {lock_fd}<"$lock_file"
    flock -w 120 "$lock_fd" || { echo "Timed out waiting for the server port lock." >&2; return 1; }

    nginx_config=$(run_sudo nginx -T 2>/dev/null) || {
        echo "Could not read the active Nginx configuration." >&2
        return 1
    }
    listeners=$(ss -H -ltn) || { echo "Could not inspect TCP listeners with ss." >&2; return 1; }

    # Recreate the process so older PM2 entries cannot keep old CLI arguments
    # or a previous working directory after a port/configuration change.
    if pm2 show "$PM2_NAME" {lock_fd}<&- >/dev/null 2>&1; then
        pm2 delete "$PM2_NAME" {lock_fd}<&-
        listeners=$(ss -H -ltn)
    fi

    while read -r candidate; do
        [[ "$candidate" =~ ^[0-9]+$ ]] && occupied["$candidate"]=1
    done < <(
        printf '%s\n' "$listeners" | awk '{ n=split($4, address, ":"); print address[n] }'
        # Other sites still reserve their upstream ports when their apps are stopped.
        printf '%s\n' "$nginx_config" | awk -v site="$FULL_DOMAIN" '
            /^# configuration file / {
                n=split($4, path, "/"); name=path[n]; sub(/:$/, "", name)
                own=(name == site || name == site ".conf")
            }
            !own && /proxy_pass[[:space:]]+http:\/\/(localhost|127\.0\.0\.1|\[::1\]):[0-9]+/ {
                match($0, /proxy_pass[[:space:]]+http:\/\/(localhost|127\.0\.0\.1|\[::1\]):[0-9]+/)
                upstream=substr($0, RSTART, RLENGTH); sub(/^.*:/, "", upstream); print upstream
            }'
    )

    candidate=5000
    if [[ "$preferred_port" =~ ^[1-9][0-9]{3,4}$ ]] &&
        (( preferred_port >= 4000 && preferred_port <= 65535 )) &&
        [[ ! ${occupied[$preferred_port]+used} ]]; then
        candidate="$preferred_port"
    fi
    while (( candidate <= 65535 )) && [[ ${occupied[$candidate]+used} ]]; do
        candidate=$((candidate + 1))
    done
    if (( candidate > 65535 )); then
        echo "No free server port in 5000–65535." >&2
        return 1
    fi
    PORT="$candidate"

    touch .env
    sed -i -E '/^[[:space:]]*(export[[:space:]]+)?PORT[[:space:]]*=/d' .env
    if [[ -s .env && $(tail -c 1 .env | wc -l) -eq 0 ]]; then printf '\n' >> .env; fi
    printf 'PORT=%s\n' "$PORT" >> .env
    echo "Starting $PM2_NAME on port $PORT."
    PORT="$PORT" pm2 start bash --interpreter none --force --name "$PM2_NAME" -- -c "$run_command" {lock_fd}<&-

    for ((attempt = 0; attempt < 30; attempt++)); do
        if curl --noproxy '*' --silent --max-time 1 --output /dev/null "http://localhost:$PORT/"; then
            ready=true
            break
        fi
        sleep 1
    done
    if [[ "$ready" != true ]]; then
        echo "$PM2_NAME did not respond on port $PORT. Check that the app listens on PORT." >&2
        pm2 logs "$PM2_NAME" --lines 15 --nostream {lock_fd}<&- >&2 || true
        pm2 delete "$PM2_NAME" {lock_fd}<&- >/dev/null 2>&1 || true
        return 1
    fi

    configure_server_proxy
    pm2 save {lock_fd}<&- >/dev/null 2>&1 || true
    exec {lock_fd}<&-
}

configure_server_proxy() {
    local existing="" tmp original replaced
    if [[ -f "/etc/nginx/sites-available/$FULL_DOMAIN" ]]; then
        existing="/etc/nginx/sites-available/$FULL_DOMAIN"
    elif [[ -f "/etc/nginx/conf.d/$FULL_DOMAIN.conf" ]]; then
        existing="/etc/nginx/conf.d/$FULL_DOMAIN.conf"
    fi

    tmp=$(mktemp)
    if [[ -n "$existing" ]]; then
        # Keep SSL certificates, redirects, and arbitrary site settings.
        original=$(run_sudo cat "$existing")
        replaced=$(printf '%s\n' "$original" | sed -E \
            "s@(proxy_pass[[:space:]]+http://(localhost|127\\.0\\.0\\.1|\\[::1\\]):)[0-9]+@\\1$PORT@g")
        if [[ "$original" == "$replaced" ]]; then
            rm -f "$tmp"
            if printf '%s\n' "$original" | grep -Eq "proxy_pass[[:space:]]+http://(localhost|127\\.0\\.0\\.1|\\[::1\\]):$PORT([/;[:space:]]|$)"; then
                return
            fi
            echo "No loopback proxy_pass found in the Nginx site for $FULL_DOMAIN." >&2
            return 1
        fi
        printf '%s\n' "$replaced" > "$tmp"
        run_sudo install -m 644 "$tmp" "$existing"
        rm -f "$tmp"
        if ! run_sudo nginx -t || ! run_sudo systemctl reload nginx; then
            printf '%s\n' "$original" | run_sudo tee "$existing" >/dev/null
            return 1
        fi
        return
    fi

    cat > "$tmp" <<EOF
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
    write_nginx_site "$FULL_DOMAIN" "$tmp"
    run_sudo nginx -t
    run_sudo systemctl reload nginx
}
