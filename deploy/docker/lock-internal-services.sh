#!/usr/bin/env bash
# Puts Loki and Mailpit behind a password (tenant isolation, phase 1).
#
# The backends run with network_mode: host, so every tenant container reaches
# whatever listens on 127.0.0.1 (and every Docker bridge IP). "Loopback only" is
# no protection against a compromised tenant: from inside one it could read the
# logs of all tenants (Loki has no auth of its own) and the mail of ladili_test
# (Mailpit), which is a copy of Diligència's real customers.
#
#   ./lock-internal-services.sh loki      Loki only answers through a Caddy gate with
#                                        basic auth; Grafana and Promtail log in
#   ./lock-internal-services.sh mailpit   Mailpit's web UI and API ask for a password
#   ./lock-internal-services.sh all       both
#   ./lock-internal-services.sh rollback  undo both (restores the .bak files)
#
# Loki: it shares the network namespace of a new "loki-gate" container (Caddy)
# and listens on that namespace's 127.0.0.1:3110 only, so nothing but the gate
# can reach it. The gate takes Loki's old place: 127.0.0.1:3100 on the host and
# the name "loki" on the logging network, so the host nginx (logs.esstrapis.org),
# Promtail and Grafana keep their URLs. It accepts the users of
# /etc/nginx/.htpasswd.loki (Promtail's) and LOKI_USER/LOKI_PASSWORD of the
# stack's .env (Grafana's, also the one to use through an SSH tunnel).
#
# Mailpit: MP_UI_AUTH_FILE with one user "mailpit"; the password is written to
# $MAILPIT_DIR/ui-password (600). SMTP (port 1025) is unchanged.
#
# Run as webcoop (docker group, no sudo). Changes go in docker-compose.override.yml
# files next to each stack; the files edited keep a .bak-<date> copy. Prints no
# secrets.
set -euo pipefail

LOG_DIR=${LOG_DIR:-$HOME/centralized-logging}
MAILPIT_DIR=${MAILPIT_DIR:-/var/www/mailpit}
NGINX_HTPASSWD=${NGINX_HTPASSWD:-/etc/nginx/.htpasswd.loki}
GATE_IMAGE=${GATE_IMAGE:-caddy:2.11.4-alpine}
LOKI_PORT=${LOKI_PORT:-3100}  # Loki's old host port, now the gate's
MAILPIT_UI_PORT=${MAILPIT_UI_PORT:-8025}
# a container on the host network, to check what a tenant can reach
PROBE_CONTAINER=${PROBE_CONTAINER:-esstrapis-back-proxy}
STAMP=$(date +%Y%m%d-%H%M%S)
MARK="# lock-internal-services.sh"

say() { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() { echo "!! $*" >&2; exit 1; }
backup() { if [ -f "$1" ]; then cp -p "$1" "$1.bak-$STAMP"; fi; }
env_value() {  # file KEY
  grep "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//" || true
}
http_code() {  # url [user:password on stdin when -a]
  curl -s -o /dev/null -m 10 -w '%{http_code}' "$@" || true
}
# HTTP status as seen from a container on the host network (a tenant's view)
probe_from_container() {  # url
  docker exec "$PROBE_CONTAINER" wget -q -S -O /dev/null -T 5 "$1" 2>&1 | awk '/HTTP\//{print $2; exit}' || true
}

# ── Loki ──────────────────────────────────────────────────────────────────────
lock_loki() {
  say "Loki ($LOG_DIR)"
  cd "$LOG_DIR"
  local compose=docker-compose.yml override=docker-compose.override.yml
  local lcfg=loki/loki-config.yaml ds=grafana/provisioning/datasources/loki.yaml
  for f in "$compose" "$lcfg" "$ds" .env; do [ -f "$f" ] || die "$LOG_DIR/$f not found"; done
  if [ -f "$override" ] && ! grep -q "$MARK" "$override"; then die "$override exists and is not ours: merge by hand"; fi

  local user pass; user=$(env_value .env LOKI_USER); pass=$(env_value .env LOKI_PASSWORD)
  [ -n "$user" ] && [ ${#pass} -ge 12 ] || die "no LOKI_USER / LOKI_PASSWORD (12+ chars) in $LOG_DIR/.env"
  [[ "$user" =~ ^[A-Za-z0-9._-]+$ ]] || die "LOKI_USER has characters Caddy's basic_auth can't take"

  # Users the gate accepts: nginx's (Promtail logs in with them, whatever path it
  # takes) and the .env one. Caddy reads bcrypt only.
  local users; users=$(mktemp)
  if [ -r "$NGINX_HTPASSWD" ]; then
    grep -E '^[A-Za-z0-9._-]+:\$2[aby]\$' "$NGINX_HTPASSWD" > "$users" || true
    { grep -vE '^\s*(#|$)' "$NGINX_HTPASSWD" | grep -vE '^[A-Za-z0-9._-]+:\$2[aby]\$' || true; } | cut -d: -f1 \
      | while read -r u; do info "WARNING: $u in $NGINX_HTPASSWD is not bcrypt: the gate won't let it in"; done
  else
    info "WARNING: can't read $NGINX_HTPASSWD: only $user will get in"
  fi
  if grep -q "^$user:" "$users"; then
    printf '%s' "$pass" | htpasswd -v -i "$NGINX_HTPASSWD" "$user" >/dev/null 2>&1 \
      || die "$user's password in .env doesn't match $NGINX_HTPASSWD: fix one of them first"
  else
    printf '%s' "$pass" | htpasswd -n -B -i "$user" | grep . >> "$users"
  fi
  info "users let in: $(cut -d: -f1 "$users" | paste -sd' ' -)"

  # 1. gate config (Caddy). The hashes go in the file itself, 600.
  mkdir -p loki-gate
  backup loki-gate/Caddyfile
  {
    echo "$MARK: Loki's only door (tenant isolation). Regenerate with the script."
    echo "{"
    echo "	admin off"
    echo "	auto_https off"
    echo "}"
    echo ":3100 {"
    echo "	basic_auth {"
    while IFS=: read -r u h; do printf '\t\t%s %s\n' "$u" "$h"; done < "$users"
    echo "	}"
    echo "	reverse_proxy 127.0.0.1:3110 {"
    echo "		flush_interval -1"
    echo "	}"
    echo "}"
  } > loki-gate/Caddyfile.new
  chmod 600 loki-gate/Caddyfile.new && mv loki-gate/Caddyfile.new loki-gate/Caddyfile
  rm -f "$users"
  docker run --rm -v "$PWD/loki-gate/Caddyfile:/etc/caddy/Caddyfile:ro" "$GATE_IMAGE" \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 \
    || die "the gate's Caddyfile does not validate"

  # 2. Loki listens on its namespace's loopback only (shared with the gate)
  if ! grep -q 'http_listen_address: 127.0.0.1' "$lcfg"; then
    backup "$lcfg"
    sed -i -E 's/^(\s*)http_listen_port: 3100\s*$/\1http_listen_address: 127.0.0.1\n\1http_listen_port: 3110/;
               s/^(\s*)grpc_listen_port: (\S+)\s*$/\1grpc_listen_address: 127.0.0.1\n\1grpc_listen_port: \2/' "$lcfg"
    grep -q 'http_listen_port: 3110' "$lcfg" || die "could not set Loki's port in $lcfg"
  fi

  # 3. compose override: Loki inside the gate's namespace; the gate takes its port and name
  backup "$override"
  cat > "$override" <<YAML
$MARK: Loki only through loki-gate (basic auth).
# Undo: ./lock-internal-services.sh rollback
services:
  loki:
    network_mode: "service:loki-gate"
    networks: !reset []
    ports: !reset []
    depends_on: [loki-gate]

  loki-gate:
    image: $GATE_IMAGE
    container_name: loki-gate
    restart: unless-stopped
    volumes:
      - ./loki-gate/Caddyfile:/etc/caddy/Caddyfile:ro
    networks:
      logging:
        aliases: [loki]
    ports:
      - "127.0.0.1:$LOKI_PORT:3100"
    logging:
      driver: json-file
      options: { max-size: 10m, max-file: "3" }
YAML
  docker compose config -q || die "docker compose config fails with the override"

  # 4. Grafana logs in to the gate (LOKI_USER/LOKI_PASSWORD are already in its env)
  if ! grep -q 'basicAuthUser' "$ds"; then
    backup "$ds"
    cat >> "$ds" <<'YAML'
    # the gate in front of Loki (lock-internal-services.sh)
    basicAuth: true
    basicAuthUser: ${LOKI_USER}
    secureJsonData:
      basicAuthPassword: ${LOKI_PASSWORD}
YAML
  fi

  # 5. restart: Promtail buffers and retries the few seconds Loki is away
  docker compose up -d --force-recreate loki-gate loki grafana 2>&1 | grep -vE '^\s*$' | sed 's/^/   /'

  say "Loki checks"
  local code waited=0
  while :; do
    code=$(printf 'user = "%s:%s"\n' "$user" "$pass" | http_code -K - http://127.0.0.1:$LOKI_PORT/ready)
    [ "$code" = 200 ] && break
    [ $waited -ge 120 ] && die "Loki not ready through the gate after 120 s (HTTP $code). Undo: $0 rollback"
    sleep 5; waited=$((waited + 5))
  done
  info "with password, 127.0.0.1:$LOKI_PORT/ready: 200 (after ${waited}s)"
  code=$(http_code http://127.0.0.1:$LOKI_PORT/loki/api/v1/labels); info "without password: $code (expect 401)"
  [ "$code" = 401 ] || die "Loki answers without a password"
  code=$(probe_from_container http://127.0.0.1:$LOKI_PORT/loki/api/v1/labels); info "from $PROBE_CONTAINER: ${code:-no answer} (expect 401)"
  code=$(probe_from_container http://127.0.0.1:3110/loki/api/v1/labels); info "port 3110 from $PROBE_CONTAINER: ${code:-no answer} (expect no answer)"
  local gip; gip=$(docker inspect loki-gate --format '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' | awk '{print $1}')
  code=$(probe_from_container "http://$gip:3110/loki/api/v1/labels"); info "gate IP $gip:3110 from $PROBE_CONTAINER: ${code:-no answer} (expect no answer)"
  local gu gp; gu=$(env_value .env GF_SECURITY_ADMIN_USER); gp=$(env_value .env GF_SECURITY_ADMIN_PASSWORD)
  local gport; gport=$(env_value .env GRAFANA_PORT); gport=${gport:-3000}
  if [ -n "$gu" ] && [ -n "$gp" ]; then
    sleep 5
    code=$(printf 'user = "%s:%s"\n' "$gu" "$gp" | curl -s -m 20 -K - "http://127.0.0.1:$gport/api/datasources/uid/loki/health" | tr -d '\n' | cut -c1-160)
    info "Grafana → Loki: $code"
  fi
  info "Promtail: watch it pushes again (2xx, no 401):"
  info "  curl -s 127.0.0.1:9080/metrics | grep 'promtail_request_duration_seconds_count'"
  info "SSH-tunnel queries to Loki now need -u \"\$LOKI_USER:\$LOKI_PASSWORD\" (from $LOG_DIR/.env)"
}

# ── Mailpit ───────────────────────────────────────────────────────────────────
lock_mailpit() {
  say "Mailpit ($MAILPIT_DIR)"
  cd "$MAILPIT_DIR"
  local override=docker-compose.override.yml
  [ -f docker-compose.yml ] || die "$MAILPIT_DIR/docker-compose.yml not found"
  if [ -f "$override" ] && ! grep -q "$MARK" "$override"; then die "$override exists and is not ours: merge by hand"; fi
  local pass
  if [ -s ui-password ]; then pass=$(cat ui-password)
  else
    pass=$(openssl rand -base64 36 | tr -dc 'A-Za-z0-9' | cut -c1-28)
    (umask 077; printf '%s\n' "$pass" > ui-password)
  fi
  # bcrypt hash only (readable by the container whatever user it runs as)
  printf '%s' "$pass" | htpasswd -n -B -i mailpit | grep . > ui-auth.new
  chmod 644 ui-auth.new && mv ui-auth.new ui-auth
  backup "$override"
  cat > "$override" <<YAML
$MARK: web UI and API behind a password (ui-password).
# Undo: ./lock-internal-services.sh rollback
services:
  mailpit:
    environment:
      MP_UI_AUTH_FILE: /ui-auth
    volumes:
      - ./ui-auth:/ui-auth:ro
YAML
  docker compose config -q || die "docker compose config fails with the override"
  docker compose up -d --force-recreate 2>&1 | grep -vE '^\s*$' | sed 's/^/   /'

  say "Mailpit checks"
  local code waited=0
  while :; do
    code=$(printf 'user = "mailpit:%s"\n' "$pass" | http_code -K - http://127.0.0.1:$MAILPIT_UI_PORT/api/v1/messages)
    [ "$code" = 200 ] && break
    [ $waited -ge 60 ] && die "Mailpit doesn't answer with the password after 60 s (HTTP $code). Undo: $0 rollback"
    sleep 3; waited=$((waited + 3))
  done
  info "with password: 200"
  code=$(http_code http://127.0.0.1:$MAILPIT_UI_PORT/api/v1/messages); info "without password: $code (expect 401)"
  [ "$code" = 401 ] || die "Mailpit answers without a password"
  code=$(probe_from_container http://127.0.0.1:$MAILPIT_UI_PORT/api/v1/messages); info "from $PROBE_CONTAINER: ${code:-no answer} (expect 401)"
  info "web UI: user mailpit, password in $MAILPIT_DIR/ui-password"
}

# ── rollback ──────────────────────────────────────────────────────────────────
restore_latest() {  # file: back to its newest .bak-* (made by this script)
  local f=$1 b; b=$(ls -1 "$f".bak-* 2>/dev/null | sort | tail -1 || true)
  if [ -n "$b" ]; then cp -p "$b" "$f"; info "restored $f from $(basename "$b")"; fi
}
rollback() {
  say "Rollback Loki"
  if [ -f "$LOG_DIR/docker-compose.override.yml" ] && grep -q "$MARK" "$LOG_DIR/docker-compose.override.yml"; then
    cd "$LOG_DIR"
    mv docker-compose.override.yml "docker-compose.override.yml.off-$STAMP"
    # the config files back to their state before the first run
    for f in loki/loki-config.yaml grafana/provisioning/datasources/loki.yaml; do
      grep -qE 'http_listen_address: 127.0.0.1|basicAuthUser' "$f" && restore_latest "$f"
    done
    # the gate holds Loki's port: away first
    docker rm -f loki-gate >/dev/null 2>&1 || true
    docker compose up -d --force-recreate loki grafana 2>&1 | grep -vE '^\s*$' | sed 's/^/   /'
  else info "nothing to undo"; fi
  say "Rollback Mailpit"
  if [ -f "$MAILPIT_DIR/docker-compose.override.yml" ] && grep -q "$MARK" "$MAILPIT_DIR/docker-compose.override.yml"; then
    cd "$MAILPIT_DIR"
    mv docker-compose.override.yml "docker-compose.override.yml.off-$STAMP"
    docker compose up -d --force-recreate 2>&1 | grep -vE '^\s*$' | sed 's/^/   /'
  else info "nothing to undo"; fi
}

case "${1:-}" in
  loki) lock_loki ;;
  mailpit) lock_mailpit ;;
  all) lock_loki; lock_mailpit ;;
  rollback) rollback ;;
  *) sed -n '2,30p' "$0"; exit 1 ;;
esac
