#!/usr/bin/env bash
# One-time setup of the invoice inbox by e-mail (issues/493) on the backend
# server. Run from /var/www/esstrapis-back, after the CI deploy of a backend
# image that has scripts/mail-inbox (main from issues/493 on), and after copying
# render.sh, deploy.sh, create-tenant.sh and mail-inbox-tokens.sh here.
#
#   ./mail-inbox-setup.sh
#
# 1. checks the live image and the scripts
# 2. tokens for every tenant + envs/_mail-inbox.env (mail-inbox-tokens.sh --all)
# 3. asks for the IMAP server and password of factures@esstrapis.org
# 4. the server-wide invoice parser (INVOICE_PARSER_API_URL/TOKEN) in
#    envs/_shared.env and in the tenants' envs that lack it
# 5. redeploys the tenants on the live tag, so they load their token
# 6. checks each tenant answers with its token, then starts the mail-inbox service
#
# Rerunnable: what is already set is kept. Secrets are never printed; each
# changed env file keeps a .bak-<date> copy.
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

ENVS=envs
SERVICE_ENV=$ENVS/_mail-inbox.env
SHARED_ENV=$ENVS/_shared.env
STAMP=$(date +%Y%m%d-%H%M%S)

say() { printf '\n== %s\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() { printf '!! %s\n' "$*" >&2; exit 1; }
ask() { local answer; read -rp "   $1 [s/N] " answer; [[ "$answer" =~ ^[sSyY]$ ]]; }

env_value() {  # file KEY
  grep "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | sed "s/^['\"]//; s/['\"]$//" || true
}

set_value() {  # file KEY (value on stdin)
  local file=$1 key=$2 value tmp; value=$(cat)
  grep -qxF "$key='$value'" "$file" && return 0
  [ -f "$file.bak-$STAMP" ] || cp -p "$file" "$file.bak-$STAMP"
  tmp=$(mktemp "$file.XXXXXX")
  chmod --reference="$file" "$tmp"
  { grep -v "^$key=" "$file" || true; printf "%s='%s'\n" "$key" "$value"; } > "$tmp"
  mv "$tmp" "$file"
}

# ── 1 ──────────────────────────────────────────────────────────────────────────
say "1. Image and scripts"
[ -f tenants.conf ] && [ -f render.sh ] && [ -f deploy.sh ] || die "Run it from the backend deploy dir"
[ -x mail-inbox-tokens.sh ] || die "mail-inbox-tokens.sh is missing here (copy it from projectes-v5 deploy/docker)"
grep -q "mail-inbox" render.sh || die "render.sh here is older than issues/493: copy the new one"
grep -q "mail-inbox" deploy.sh || die "deploy.sh here is older than issues/493: copy the new one"
grep -q "mail-inbox-tokens.sh" create-tenant.sh || info "WARNING: create-tenant.sh here is older than issues/493: new tenants won't get their address"
TAG=$(sed -n "s/^BACK_TAG=//p" .env 2>/dev/null || true)
[ -n "$TAG" ] || die "No BACK_TAG in .env"
docker run --rm --entrypoint test "webcoop/esstrapis-back:$TAG" -f scripts/mail-inbox/fetch.js \
  || die "The live image $TAG has no scripts/mail-inbox: wait for the CI deploy of main"
info "live image $TAG has the mail-inbox service"

# ── 2 ──────────────────────────────────────────────────────────────────────────
say "2. Tokens"
./mail-inbox-tokens.sh --all | sed 's/^/   /'

# ── 3 ──────────────────────────────────────────────────────────────────────────
say "3. Mailbox $(env_value "$SERVICE_ENV" INVOICE_EMAIL)"
if [ -z "$(env_value "$SERVICE_ENV" INVOICE_HOST)" ]; then
  read -rp "   IMAP server (the INVOICE_HOST of your local .env): " host
  [ -n "$host" ] || die "No IMAP server"
  printf '%s' "$host" | set_value "$SERVICE_ENV" INVOICE_HOST
fi
if [ -z "$(env_value "$SERVICE_ENV" INVOICE_EMAIL_PASSWORD)" ]; then
  read -rsp "   Password of $(env_value "$SERVICE_ENV" INVOICE_EMAIL): " pass; echo
  [ -n "$pass" ] || die "No password"
  printf '%s' "$pass" | set_value "$SERVICE_ENV" INVOICE_EMAIL_PASSWORD
  unset pass
fi
info "IMAP $(env_value "$SERVICE_ENV" INVOICE_HOST), password set"

# ── 4 ──────────────────────────────────────────────────────────────────────────
say "4. Invoice parser for tenants without their own"
PARSER_URL=$(env_value "$SHARED_ENV" INVOICE_PARSER_API_URL)
PARSER_TOKEN=$(env_value "$SHARED_ENV" INVOICE_PARSER_API_TOKEN)
if [ -z "$PARSER_URL" ] || [ -z "$PARSER_TOKEN" ]; then
  read -rp "   Parser URL [https://invoice-parser-api.esstrapis.org]: " PARSER_URL
  PARSER_URL=${PARSER_URL:-https://invoice-parser-api.esstrapis.org}
  read -rsp "   Parser API key (the one of «Lector de PDF: clau» in Configuració): " PARSER_TOKEN; echo
  [ -n "$PARSER_TOKEN" ] || die "No parser key"
  printf '%s' "$PARSER_URL" | set_value "$SHARED_ENV" INVOICE_PARSER_API_URL
  printf '%s' "$PARSER_TOKEN" | set_value "$SHARED_ENV" INVOICE_PARSER_API_TOKEN
fi
while read -r name _; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  file=$ENVS/$name.env
  if [ -z "$(env_value "$file" INVOICE_PARSER_API_URL)" ]; then
    printf '%s' "$PARSER_URL" | set_value "$file" INVOICE_PARSER_API_URL
    printf '%s' "$PARSER_TOKEN" | set_value "$file" INVOICE_PARSER_API_TOKEN
    info "$name: server parser added (used only if its Configuració has none)"
  fi
done < tenants.conf
unset PARSER_TOKEN

# ── 5 ──────────────────────────────────────────────────────────────────────────
say "5. Tenants load their token"
info "A deploy of the live tag ($TAG) to every tenant recreates them with the new envs (blue/green, no downtime)."
if ask "Run ./deploy.sh $TAG now?"; then
  ./deploy.sh "$TAG"
else
  info "Skipped: run ./deploy.sh $TAG, then this script again."
  exit 0
fi

# ── 6 ──────────────────────────────────────────────────────────────────────────
say "6. Check and start"
# a wrong token answers «Testimoni ... no vàlid» once the tenant has one, «no està activada» before
missing=()
while read -r name port _; do
  [[ -z "$name" || "$name" == \#* ]] && continue
  answer=$(curl -s -m 10 -X POST -H 'x-mail-inbox-token: check' "http://127.0.0.1:$port/api/invoice-inboxes/email" || true)
  if grep -q "no vàlid" <<<"$answer"; then info "$name ok"; else info "$name NOT ready: $answer"; missing+=("$name"); fi
done < tenants.conf
[ ${#missing[@]} -eq 0 ] || info "WARNING: their e-mails would go to Rebutjats: ${missing[*]} (pinned to an older tag?)"

./render.sh
docker compose up -d mail-inbox
sleep 20
docker logs --tail 20 esstrapis-mail-inbox 2>&1 | sed 's/^/   /'
say "Done. Follow it with: docker logs -f esstrapis-mail-inbox"
