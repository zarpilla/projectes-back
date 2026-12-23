#!/usr/bin/env bash
# Each tenant's own INVOICE_PARSER_API_TOKEN (tenant isolation, phase 1).
#
# Every tenant used to share one token for invoice-parser-api, so it could not
# be revoked for one tenant alone, and it was in every tenant's env.
#
#   ./parser-tokens.sh check            which tenants share a token (fingerprints)
#   ./parser-tokens.sh set [tenant...]  a new token for each tenant that shares one
#                                       or has none (every tenant if none named)
#   ./parser-tokens.sh finish           takes the old shared tokens out of the parser,
#                                       once no running backend uses them
#
# set: adds the new tokens to API_TOKENS in the parser's .env (old ones kept),
# recreates the parser (a few seconds; the app retries), checks each new token is
# accepted, writes it in envs/<tenant>.env, and lists the replaced tokens in
# $PARSER_DIR/retired-tokens (600). The backends load the new env on their next
# deploy: run it before rotate-db-passwords.sh rotate, which deploys every tenant,
# or deploy yourself. Then finish.
#
# create-tenant.sh calls `./parser-tokens.sh set <tenant>` for a new tenant.
# Run as webcoop from /var/www/esstrapis-back. Prints no tokens.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

PARSER_DIR=${PARSER_DIR:-/var/www/invoice-parser-api}
PARSER_URL=${PARSER_URL:-http://127.0.0.1:4000}
ENVS=envs
STAMP=$(date +%Y%m%d-%H%M%S)
KEY=INVOICE_PARSER_API_TOKEN

say() { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() { echo "!! $*" >&2; exit 1; }
env_value() {  # file KEY
  grep "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//" || true
}
fingerprint() { printf '%s' "$1" | sha256sum | cut -c1-12; }
set_value() {  # file KEY quote(''|"'"); value on stdin
  local file=$1 key=$2 q=$3 value tmp; value=$(cat)
  cp -p "$file" "$file.bak-$STAMP"
  tmp=$(mktemp "$file.XXXXXX")
  chmod --reference="$file" "$tmp"
  { grep -v "^$key=" "$file" || true; printf '%s=%s%s%s\n' "$key" "$q" "$value" "$q"; } > "$tmp"
  mv "$tmp" "$file"
}
# 403 = token refused; anything else (400: no file sent) = accepted
accepted() {  # token
  local code
  code=$(printf 'header = "X-API-Key: %s"\n' "$1" | curl -s -o /dev/null -m 10 -w '%{http_code}' -K - -X POST "$PARSER_URL/api/parse" || true)
  [ "$code" = 400 ]
}
wait_parser() {
  local i
  for i in $(seq 1 30); do
    curl -sf -m 3 "$PARSER_URL/api/health" >/dev/null 2>&1 && return 0
    sleep 2
  done
  die "invoice-parser-api not healthy after 60 s"
}

TENANTS_ALL=()
while read -r name _; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  TENANTS_ALL+=("$name")
done < tenants.conf

[ -f "$PARSER_DIR/.env" ] || die "$PARSER_DIR/.env not found"
api_tokens() { env_value "$PARSER_DIR/.env" API_TOKENS | tr ',' '\n' | sed 's/^ *//; s/ *$//' | grep . || true; }

# how many tenant envs hold this token
users_of() {  # token
  local t n=0
  for t in "${TENANTS_ALL[@]}"; do [ "$(env_value "$ENVS/$t.env" $KEY)" = "$1" ] && n=$((n + 1)); done
  echo $n
}

check() {
  say "Tenants per parser token (fingerprints)"
  local t tok
  for t in "${TENANTS_ALL[@]}"; do
    tok=$(env_value "$ENVS/$t.env" $KEY)
    if [ -n "$tok" ]; then echo "$(fingerprint "$tok") $t"; else echo "none $t"; fi
  done | sort | awk '{a[$1]=a[$1]" "$2; c[$1]++} END {for (k in a) printf "   %s (%d):%s\n", k, c[k], a[k]}'
  info "API_TOKENS in the parser: $(api_tokens | wc -l)"
  [ -s "$PARSER_DIR/retired-tokens" ] && info "waiting for finish: $(grep -c . "$PARSER_DIR/retired-tokens") retired token(s)"
  return 0
}

set_tokens() {
  local t tok new list=() names=() retired=()
  local current; current=$(api_tokens)
  for t in "$@"; do
    [ -f "$ENVS/$t.env" ] || die "$ENVS/$t.env not found"
    tok=$(env_value "$ENVS/$t.env" $KEY)
    if [ -n "$tok" ] && [ "$(users_of "$tok")" = 1 ] && grep -qxF "$tok" <<<"$current"; then
      info "$t: already has its own token"; continue
    fi
    [ -n "$tok" ] && retired+=("$tok")
    new=$(openssl rand -hex 24)
    list+=("$new"); names+=("$t")
  done
  [ ${#names[@]} -gt 0 ] || { say "nothing to do"; return 0; }

  say "Parser: adding ${#names[@]} token(s), old ones kept until finish"
  local all; all=$( { api_tokens; printf '%s\n' "${list[@]}"; } | paste -sd, -)
  printf '%s' "$all" | set_value "$PARSER_DIR/.env" API_TOKENS ''
  if [ ${#retired[@]} -gt 0 ]; then
    (umask 077; { cat "$PARSER_DIR/retired-tokens" 2>/dev/null || true; printf '%s\n' "${retired[@]}"; } | sort -u > "$PARSER_DIR/retired-tokens.new")
    mv "$PARSER_DIR/retired-tokens.new" "$PARSER_DIR/retired-tokens"
  fi
  (cd "$PARSER_DIR" && docker compose up -d 2>&1 | grep -vE '^\s*$' | sed 's/^/   /')
  wait_parser

  local i
  for i in "${!names[@]}"; do
    t=${names[$i]}
    accepted "${list[$i]}" || die "$t: the parser refuses its new token (env not changed; .env backup: $PARSER_DIR/.env.bak-$STAMP)"
    printf '%s' "${list[$i]}" | set_value "$ENVS/$t.env" $KEY "'"
    info "$t: own token set (loaded on its next deploy)"
  done
  # the template of new tenants must not hand out a shared token
  if [ -f "$ENVS/_shared.env" ] && grep -q "^$KEY=" "$ENVS/_shared.env"; then
    cp -p "$ENVS/_shared.env" "$ENVS/_shared.env.bak-$STAMP"
    sed -i "/^$KEY=/d" "$ENVS/_shared.env"
    info "removed $KEY from $ENVS/_shared.env"
  fi
}

finish() {
  [ -s "$PARSER_DIR/retired-tokens" ] || { say "nothing to finish"; return 0; }
  say "Retiring old tokens"
  # tokens held by running containers (any of them, not only backends)
  local running c tok keep=() drop=()
  running=$(for c in $(docker ps -q); do
    docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n "s/^$KEY=//p" | tr -d "'\""
  done | sort -u)
  while read -r tok; do
    [ -n "$tok" ] || continue
    if grep -qxF "$tok" <<<"$running"; then keep+=("$tok"); info "$(fingerprint "$tok"): still used by a running container, kept"
    elif [ "$(users_of "$tok")" != 0 ]; then keep+=("$tok"); info "$(fingerprint "$tok"): still in a tenant env, kept"
    else drop+=("$tok"); fi
  done < "$PARSER_DIR/retired-tokens"
  if [ ${#drop[@]} -gt 0 ]; then
    local all; all=$(api_tokens | grep -vxF -f <(printf '%s\n' "${drop[@]}") | paste -sd, - || true)
    [ -n "$all" ] || die "that would leave the parser without tokens"
    printf '%s' "$all" | set_value "$PARSER_DIR/.env" API_TOKENS ''
    (cd "$PARSER_DIR" && docker compose up -d 2>&1 | grep -vE '^\s*$' | sed 's/^/   /')
    wait_parser
    for tok in "${drop[@]}"; do
      accepted "$tok" && die "$(fingerprint "$tok") is still accepted after the restart"
      info "$(fingerprint "$tok"): removed, refused now"
    done
  fi
  (umask 077; printf '%s\n' "${keep[@]+"${keep[@]}"}" | grep . > "$PARSER_DIR/retired-tokens.new" || true)
  mv "$PARSER_DIR/retired-tokens.new" "$PARSER_DIR/retired-tokens"
  [ ${#keep[@]} -eq 0 ] && rm -f "$PARSER_DIR/retired-tokens" && info "all old tokens retired"
  return 0
}

case "${1:-}" in
  check) check ;;
  set) shift; if [ $# -eq 0 ]; then set_tokens "${TENANTS_ALL[@]}"; else set_tokens "$@"; fi ;;
  finish) finish ;;
  *) sed -n '2,23p' "$0"; exit 1 ;;
esac
