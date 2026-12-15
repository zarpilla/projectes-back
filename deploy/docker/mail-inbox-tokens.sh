#!/usr/bin/env bash
# The invoice inbox by e-mail (issues/493): factures+<tenant>@esstrapis.org.
#
# envs/_mail-inbox.env is the env of the `mail-inbox` service (render.sh adds
# it to docker-compose.yml when the file exists): the IMAP account and the
# master key MAIL_INBOX_SECRET. Each tenant gets only its own token,
# MAIL_INBOX_TOKEN = HMAC(master, "esstrapis-mail-inbox:<tenant>"), the same
# derivation as tenantToken() in scripts/mail-inbox/fetch.js, and its name as
# MAIL_INBOX_TENANT (the inbox screen shows factures+<tenant>@).
#
#   ./mail-inbox-tokens.sh --all          every tenant of tenants.conf
#   ./mail-inbox-tokens.sh <tenant>...    these tenants (after create-tenant.sh)
#
# The first run creates envs/_mail-inbox.env (mode 600) with a new master key
# and empty IMAP settings to fill in. Tenants read the token on their next
# deploy (or ./deploy.sh <tag> <tenant>). Keys are never printed; each changed
# file keeps a .bak-<date> copy.
set -euo pipefail
cd "$(dirname "$0")"

ENVS=${ENVS:-envs}
SERVICE_ENV=$ENVS/_mail-inbox.env
STAMP=$(date +%Y%m%d-%H%M%S)

die() { echo "!! $*" >&2; exit 1; }

env_value() {  # file KEY
  grep "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//" || true
}

set_value() {  # file KEY (value on stdin)
  local file=$1 key=$2 value tmp; value=$(cat)
  grep -qxF "$key='$value'" "$file" && return 1
  cp -p "$file" "$file.bak-$STAMP"
  tmp=$(mktemp "$file.XXXXXX")
  chmod --reference="$file" "$tmp"
  { grep -v "^$key=" "$file" || true; printf "%s='%s'\n" "$key" "$value"; } > "$tmp"
  mv "$tmp" "$file"
}

if [ ! -f "$SERVICE_ENV" ]; then
  umask 077
  cat > "$SERVICE_ENV" <<CONF
# mail-inbox service (issues/493): see mail-inbox-tokens.sh
INVOICE_HOST=''
INVOICE_EMAIL='factures@esstrapis.org'
INVOICE_EMAIL_PASSWORD=''
MAIL_INBOX_SECRET='$(openssl rand -base64 48 | tr -d '\n')'
MAIL_INBOX_TENANTS_CONF='/opt/app/tenants.conf'
MAIL_INBOX_INTERVAL='300'
CONF
  echo "Created $SERVICE_ENV: fill in INVOICE_HOST and INVOICE_EMAIL_PASSWORD."
fi

MASTER=$(env_value "$SERVICE_ENV" MAIL_INBOX_SECRET)
[ ${#MASTER} -ge 32 ] || die "MAIL_INBOX_SECRET in $SERVICE_ENV is missing or too short"

if [ "${1:-}" = --all ]; then
  mapfile -t TENANTS < <(grep -vE '^\s*(#|$)' tenants.conf | awk '{print $1}')
else
  TENANTS=("$@")
fi
[ ${#TENANTS[@]} -gt 0 ] || die "usage: $0 --all | <tenant>..."

for t in "${TENANTS[@]}"; do
  file=$ENVS/$t.env
  [ -f "$file" ] || die "no $file"
  token=$(MASTER=$MASTER TENANT=$t python3 -c '
import base64, hashlib, hmac, os
mac = hmac.new(os.environ["MASTER"].encode(), ("esstrapis-mail-inbox:" + os.environ["TENANT"]).encode(), hashlib.sha256).digest()
print(base64.urlsafe_b64encode(mac).decode().rstrip("="))')
  if printf '%s' "$token" | set_value "$file" MAIL_INBOX_TOKEN; then echo "$t: token set"; else echo "$t: unchanged"; fi
  # its own name, for the address the inbox screen shows (factures+<t>@)
  printf '%s' "$t" | set_value "$file" MAIL_INBOX_TENANT || true
done
