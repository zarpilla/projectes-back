#!/usr/bin/env bash
# A new, unique MySQL password for each tenant, without downtime (tenant
# isolation, phase 1).
#
# Until 2026-12 several tenants shared one DATABASE_PASSWORD (old PM2 configs)
# and the MySQL user is the tenant's name, so the env of one tenant opened the
# databases of the others. create-tenant.sh already makes a unique one.
#
#   sudo ./rotate-db-passwords.sh check                 report only: shared passwords,
#                                                       hosts, plugins, extra grants
#   sudo ./rotate-db-passwords.sh rotate [tenant...]    every tenant in tenants.conf if none
#        --no-deploy   set the passwords and envs only; deploy yourself, then run finish
#   sudo ./rotate-db-passwords.sh finish [tenant...]    drop the old passwords
#
# rotate, per tenant:
#   1. ALTER USER ... RETAIN CURRENT PASSWORD: the new password works and so does
#      the old one (MySQL 8 dual passwords), so the running backend is not affected;
#   2. checks both log in, writes DATABASE_PASSWORD in envs/<tenant>.env (.bak kept);
#   3. revokes grants on databases that no longer exist (e.g. projectesdemo.*).
# Then deploy.sh (as the user who ran sudo) with each tenant's current image
# (BACK_TAG, or its pinned.conf tag), so the new slots load the new env. Then
# finish: for each tenant whose running containers all use the new password,
# ALTER USER ... DISCARD OLD PASSWORD. A tenant whose deploy failed keeps both
# passwords (its old slot still serves); fix it, deploy it and run finish.
#
# Run from /var/www/esstrapis-back with sudo (MySQL root through the socket, like
# tenant-dumps.sh). Prints no secrets. Log: rotate-db-passwords.log.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }

ENVS=envs
STAMP=$(date +%Y%m%d-%H%M%S)
LOG=rotate-db-passwords.log
RUN_AS=${SUDO_USER:-}

say() { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() { echo "!! $*" >&2; exit 1; }
sql() { mysql --protocol=socket -N -B "$@"; }
env_value() {  # file KEY
  grep "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//" || true
}
fingerprint() { printf '%s' "$1" | sha256sum | cut -c1-12; }
# Letters and digits after a fixed prefix (what create-tenant.sh does): no
# escaping in SQL, .env or shell, and any password policy is met.
new_password() { printf 'Aa1_%s' "$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | cut -c1-32)"; }

# Sets KEY='value' in an env file: backup, same owner and mode. Value on stdin.
set_value() {  # file KEY
  local file=$1 key=$2 value tmp; value=$(cat)
  cp -p "$file" "$file.bak-$STAMP"
  tmp=$(mktemp "$file.XXXXXX")
  chmod --reference="$file" "$tmp"; chown --reference="$file" "$tmp"
  { grep -v "^$key=" "$file" || true; printf "%s='%s'\n" "$key" "$value"; } > "$tmp"
  mv "$tmp" "$file"
}

# --no-defaults: as root, an option file (/root/.my.cnf) with root's password
# would win over MYSQL_PWD and every tenant login would fail
can_login() {  # user password [db]
  MYSQL_PWD="$2" mysql --no-defaults -h 127.0.0.1 -u "$1" -N -B ${3:+"$3"} -e 'select 1' >/dev/null 2>&1
}

hosts_of() {  # user
  sql -e "SELECT host FROM mysql.user WHERE user = '$1'"
}

has_old_password() {  # user host
  [ "$(sql -e "SELECT JSON_CONTAINS_PATH(COALESCE(User_attributes, '{}'), 'one', '\$.additional_password')
               FROM mysql.user WHERE user = '$1' AND host = '$2'")" = 1 ]
}

TENANTS_ALL=()
while read -r name _; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  TENANTS_ALL+=("$name")
done < tenants.conf

pick_tenants() {  # names from the command line, or all
  if [ $# -eq 0 ]; then TENANTS=("${TENANTS_ALL[@]}"); return; fi
  TENANTS=()
  local t
  for t in "$@"; do
    printf '%s\n' "${TENANTS_ALL[@]}" | grep -qxF "$t" || die "unknown tenant: $t"
    TENANTS+=("$t")
  done
}

tenant_vars() {  # tenant → U DB PW FILE
  FILE="$ENVS/$1.env"
  [ -f "$FILE" ] || die "$FILE not found"
  U=$(env_value "$FILE" DATABASE_USERNAME); DB=$(env_value "$FILE" DATABASE_NAME); PW=$(env_value "$FILE" DATABASE_PASSWORD)
  [[ "$U" =~ ^[A-Za-z0-9_]+$ && "$DB" =~ ^[A-Za-z0-9_]+$ && -n "$PW" ]] || die "$1: bad DATABASE_* in $FILE"
}

# Grants on databases other than its own. Prints "<schema> <exists 0|1>".
other_schemas() {  # user own_db
  sql -e "SELECT DISTINCT d.Db, (SELECT COUNT(*) FROM information_schema.schemata s WHERE s.schema_name = d.Db)
          FROM mysql.db d WHERE d.User = '$1' AND d.Db <> '$2'"
}

# ── check ─────────────────────────────────────────────────────────────────────
check() {
  say "Tenants sharing a database password (fingerprints, not the passwords)"
  local t shared
  shared=$(for t in "${TENANTS_ALL[@]}"; do tenant_vars "$t"; echo "$(fingerprint "$PW") $t"; done | sort \
    | awk '{a[$1]=a[$1]" "$2; c[$1]++} END {for (k in a) if (c[k] > 1) print "   " k ":" a[k]}')
  echo "${shared:-   none}"

  say "MySQL accounts"
  local h plugin glob
  for t in "${TENANTS_ALL[@]}"; do
    tenant_vars "$t"
    for h in $(hosts_of "$U"); do
      plugin=$(sql -e "SELECT plugin FROM mysql.user WHERE user = '$U' AND host = '$h'")
      glob=$(sql -e "SHOW GRANTS FOR '$U'@'$h'" | grep -E ' ON \*\.\* ' | grep -v '^GRANT USAGE ON \*\.\*' || true)
      printf '   %-18s %s@%s %s' "$t" "$U" "$h" "$plugin"
      has_old_password "$U" "$h" && printf '  [old password still valid: run finish]'
      [ -n "$glob" ] && printf '  [GLOBAL PRIVILEGES]'
      [ "$h" != localhost ] && printf '  [host is not localhost]'
      echo
    done
    while read -r schema exists; do
      [ -n "$schema" ] || continue
      if [ "$exists" = 0 ]; then info "   grant on $schema.* (database gone: rotate revokes it)"
      else info "   grant on $schema.* (database exists: check it by hand)"; fi
    done < <(other_schemas "$U" "$DB")
  done
}

# ── rotate ────────────────────────────────────────────────────────────────────
ROTATED=()
rotate_one() {  # tenant
  local t=$1 new h schema exists
  tenant_vars "$t"
  local hosts; hosts=$(hosts_of "$U")
  [ -n "$hosts" ] || { info "$t: no MySQL user $U, skipped"; return 1; }
  for h in $hosts; do
    [[ "$h" =~ ^[A-Za-z0-9.%_:-]+$ ]] || { info "$t: odd host '$h', skipped"; return 1; }
    if has_old_password "$U" "$h"; then info "$t: $U@$h already has an old password pending: run finish first, skipped"; return 1; fi
  done
  can_login "$U" "$PW" "$DB" || { info "$t: the password in its env doesn't work now, skipped"; return 1; }

  new=$(new_password)
  for h in $hosts; do
    printf "ALTER USER '%s'@'%s' IDENTIFIED BY '%s' RETAIN CURRENT PASSWORD;\n" "$U" "$h" "$new" | sql
  done
  can_login "$U" "$new" "$DB" || die "$t: the new password doesn't log in (the old one still does, env untouched)"
  can_login "$U" "$PW" "$DB" || die "$t: the old password stopped working, the running backend may fail: check now"
  printf '%s' "$new" | set_value "$FILE" DATABASE_PASSWORD
  info "$t: new password set (also valid: the old one, until finish)"

  while read -r schema exists; do
    [ -n "$schema" ] && [ "$exists" = 0 ] || continue
    for h in $hosts; do
      # (both in one REVOKE is only valid at the global level)
      sql -e "REVOKE ALL PRIVILEGES ON \`$schema\`.* FROM '$U'@'$h'"
      sql -e "REVOKE GRANT OPTION ON \`$schema\`.* FROM '$U'@'$h'" 2>/dev/null || true
    done
    info "$t: revoked grants on $schema.* (database gone)"
  done < <(other_schemas "$U" "$DB")
  ROTATED+=("$t")
}

deploy_rotated() {
  [ -n "$RUN_AS" ] || die "not run through sudo: deploy by hand (./deploy.sh <tag> ${ROTATED[*]}), then: sudo $0 finish ${ROTATED[*]}"
  local tag pinned t base
  base=$(sed -n 's/^BACK_TAG=//p' .env)
  [ -n "$base" ] || die "no BACK_TAG in .env"
  declare -A BY_TAG=()
  for t in "${ROTATED[@]}"; do
    pinned=$(awk -v t="$t" '$1 == t {print $2}' pinned.conf 2>/dev/null || true)
    tag=${pinned:-$base}
    BY_TAG[$tag]="${BY_TAG[$tag]:-} $t"
  done
  for tag in "${!BY_TAG[@]}"; do
    say "deploy $tag to${BY_TAG[$tag]}"
    # shellcheck disable=SC2086
    sudo -u "$RUN_AS" ./deploy.sh "$tag" ${BY_TAG[$tag]} || info "deploy.sh failed for some of${BY_TAG[$tag]}: finish skips them"
  done
}

# ── finish ────────────────────────────────────────────────────────────────────
# Every running container of this tenant's DB user must hold the new password.
containers_ready() {  # user password → 0 when none uses another password
  local c u p bad=0
  for c in $(docker ps -q); do
    u=$(docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^DATABASE_USERNAME=//p' | tr -d "'\"")
    [ "$u" = "$1" ] || continue
    p=$(docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^DATABASE_PASSWORD=//p' | tr -d "'\"")
    if [ "$p" != "$2" ]; then
      info "   $(docker inspect "$c" --format '{{.Name}}' | tr -d /) still runs with the old password"
      bad=1
    fi
  done
  return $bad
}

finish_one() {  # tenant
  local t=$1 h pending=0
  tenant_vars "$t"
  for h in $(hosts_of "$U"); do has_old_password "$U" "$h" && pending=1; done
  [ $pending = 1 ] || { info "$t: nothing pending"; return 0; }
  if ! containers_ready "$U" "$PW"; then info "$t: old password KEPT (deploy it, then finish again)"; return 1; fi
  can_login "$U" "$PW" "$DB" || { info "$t: the env password doesn't log in: old password KEPT"; return 1; }
  for h in $(hosts_of "$U"); do sql -e "ALTER USER '$U'@'$h' DISCARD OLD PASSWORD"; done
  can_login "$U" "$PW" "$DB" || die "$t: the new password stopped working after DISCARD: check now"
  info "$t: old password discarded"
}

ACTION=${1:-}; shift || true
NO_DEPLOY=false
ARGS=()
for a in "$@"; do [ "$a" = --no-deploy ] && NO_DEPLOY=true || ARGS+=("$a"); done
pick_tenants "${ARGS[@]}"

case "$ACTION" in
  check) check ;;
  rotate)
    exec > >(tee -a "$LOG") 2>&1
    say "$(date -Is) rotate ${TENANTS[*]}"
    for t in "${TENANTS[@]}"; do rotate_one "$t" || true; done
    [ ${#ROTATED[@]} -gt 0 ] || { say "nothing rotated"; exit 0; }
    if $NO_DEPLOY; then
      say "Now deploy ${ROTATED[*]} with their current tags, then: sudo $0 finish ${ROTATED[*]}"; exit 0
    fi
    deploy_rotated
    say "finish"
    fails=0
    for t in "${ROTATED[@]}"; do finish_one "$t" || fails=1; done
    say "$(date -Is) done$([ $fails = 1 ] && echo ', some tenants still have both passwords (see above)')"
    ;;
  finish)
    exec > >(tee -a "$LOG") 2>&1
    say "$(date -Is) finish ${TENANTS[*]}"
    for t in "${TENANTS[@]}"; do finish_one "$t" || true; done
    ;;
  *) sed -n '2,30p' "$0"; exit 1 ;;
esac
