#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Luca Knaak
# Portions Copyright (c) 2026 Deep Network GmbH
#
# Provisions everything on the Entra ID side that Logify admin rights depend on:
#
#   1. one security group covering the whole application. Admin is not split
#      between the timesheet and timeoff halves
#   2. the members of that group
#   3. the `groups` claim on the app registration, without which
#      no group membership reaches the app and nobody is an admin
#
# Idempotent: an existing group is reused, an existing membership is left alone,
# and an app registration that already emits the claim is skipped. Re-running is
# safe.
#
# Each group's Object ID is what AZURE_AD_ADMIN_GROUP_ID holds in the matching
# deployment; the script prints it at the end. Membership is read from the
# token at every sign-in, so changes take effect on next login.
#
# Configuration comes from the environment, nothing tenant-specific is stored
# in this file:
#
#   LOGIFY_ADMIN_GROUP    group display name             (default: logify-admins)
#   LOGIFY_ADMIN_MEMBERS  space-separated UPNs to add     (e.g. "admin@example.com")
#   LOGIFY_APP_CLIENT_ID  the app registration's client ID (same as AZURE_AD_CLIENT_ID)
#
# Usage:
#   LOGIFY_ADMIN_MEMBERS="admin@example.com" LOGIFY_APP_CLIENT_ID=<client-id> \
#     ./scripts/create-entra-admin-groups.sh            # asks before writing
#   ... ./scripts/create-entra-admin-groups.sh --yes      # no prompt
#   ... ./scripts/create-entra-admin-groups.sh --dry-run  # show the plan only
#
set -euo pipefail

# Named *-admins so it does not collide with an app registration called
# "logify". Entra would allow the clash (different object types), but it makes
# the directory harder to read.
ADMIN_GROUPS="${LOGIFY_ADMIN_GROUP:-logify-admins}"

# Who belongs in the group. Verify the UPNs before running: a typo here ends
# the run with "user not found" rather than a half-filled group.
members_for() {
  echo "${LOGIFY_ADMIN_MEMBERS:-}"
}

description_for() {
  echo "Logify admin rights (timesheet + timeoff)"
}

# The app registration that should emit the groups claim. An app registration
# that does not emit it sends no groups at all, so nobody becomes an admin.
apps_for() {
  echo "${LOGIFY_APP_CLIENT_ID:-}"
}

# "Security groups" — every security group the person is directly in. The
# alternative, ApplicationGroup, emits only groups assigned to the enterprise
# app; switch to it if anyone ever lands in enough groups to overflow the claim.
CLAIM_VALUE="SecurityGroup"

ASSUME_YES=false
DRY_RUN=false
for arg in "$@"; do
  case "$arg" in
    --yes|-y) ASSUME_YES=true ;;
    --dry-run|-n) DRY_RUN=true; ASSUME_YES=true ;;
    -h|--help) sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

[ -n "${LOGIFY_APP_CLIENT_ID:-}" ] || echo "WARNING: LOGIFY_APP_CLIENT_ID is not set; the groups claim will not be configured." >&2
[ -n "${LOGIFY_ADMIN_MEMBERS:-}" ] || echo "WARNING: LOGIFY_ADMIN_MEMBERS is not set; the group will have no members." >&2

command -v az >/dev/null || { echo "az CLI not found. Install it first: brew install azure-cli" >&2; exit 1; }

# A stale or missing login fails later in confusing ways; catch it up front.
if ! az account show -o none 2>/dev/null; then
  echo "Not signed in. Run: az login --tenant <your-tenant-id>" >&2
  exit 1
fi
TENANT=$(az account show --query tenantId -o tsv)
SIGNED_IN=$(az account show --query user.name -o tsv)

app_name() {
  az ad app show --id "$1" --query displayName -o tsv 2>/dev/null || echo "<unknown app>"
}

# A service-principal login can often read app registrations but not the
# directory's groups or users, which otherwise surfaces as a bare "Insufficient
# privileges" halfway through. Say what to do about it instead.
denied() {
  case "$1" in
    *"Insufficient privileges"*|*"Authorization_RequestDenied"*|*"Forbidden"*) return 0 ;;
  esac
  return 1
}

no_permission() {
  echo "ERROR: this login cannot $1 in the directory." >&2
  echo "       Creating groups needs the Groups Administrator role (or" >&2
  echo "       Group.ReadWrite.All). Sign in as yourself rather than a" >&2
  echo "       service principal:" >&2
  echo "         az login --tenant $TENANT" >&2
  exit 1
}

# Returns the group's object id, or empty if it does not exist yet.
group_lookup() {
  local name="$1" out
  if out=$(az ad group list --filter "displayName eq '$name'" --query "[0].id" -o tsv 2>&1); then
    [ "$out" = "None" ] && out=""
    printf '%s' "$out"
    return 0
  fi
  denied "$out" && no_permission "read groups"
  echo "ERROR: could not look up group '$name':" >&2
  printf '%s\n' "$out" | sed 's/^/       /' >&2
  exit 1
}

echo "Tenant:    $TENANT"
echo "Signed in: $SIGNED_IN"
echo
echo "Plan:"
for g in $ADMIN_GROUPS; do
  echo "  group $g"
  for m in $(members_for "$g"); do echo "      member  $m"; done
  for a in $(apps_for "$g"); do echo "      claim   $a ($(app_name "$a")) -> $CLAIM_VALUE"; done
done
echo

if [ "$DRY_RUN" = true ]; then
  echo "Dry run - nothing was written."
  exit 0
fi

# Checked after the dry run, so the plan can be reviewed from any login, and
# before the prompt, so nobody confirms something this login cannot carry out.
PROBE=$(az ad group list --query "[0].id" -o tsv 2>&1) || {
  denied "$PROBE" && no_permission "read groups"
  echo "ERROR: could not reach the directory:" >&2
  printf '%s\n' "$PROBE" | sed 's/^/       /' >&2
  exit 1
}

if [ "$ASSUME_YES" != true ]; then
  printf "Apply this to the tenant above? [y/N] "
  read -r reply
  case "$reply" in [yY]*) ;; *) echo "Aborted."; exit 0 ;; esac
fi

# Resolve every UPN before creating anything, so a typo cannot leave the tenant
# with groups that are missing half their members.
resolve_user() {
  local upn="$1" id err
  if id=$(az ad user show --id "$upn" --query id -o tsv 2>/dev/null) && [ -n "$id" ]; then
    echo "$id"
    return 0
  fi
  err=$(az ad user show --id "$upn" 2>&1 >/dev/null || true)
  denied "$err" && no_permission "read users"
  echo "ERROR: no user '$upn' in this tenant." >&2
  local prefix="${upn%%@*}"
  prefix="${prefix%%.*}"
  local hits
  hits=$(az ad user list --filter "startswith(mailNickname,'$prefix')" --query "[].userPrincipalName" -o tsv 2>/dev/null || true)
  [ -n "$hits" ] && { echo "       did you mean one of:" >&2; echo "$hits" | sed 's/^/         /' >&2; }
  return 1
}

echo "Resolving members..."
RESOLVED=""
for g in $ADMIN_GROUPS; do
  for m in $(members_for "$g"); do
    case " $RESOLVED " in
      *" $m="*) continue ;;
    esac
    id=$(resolve_user "$m") || exit 1
    RESOLVED="$RESOLVED $m=$id"
    echo "  $m -> $id"
  done
done

user_id() {
  for pair in $RESOLVED; do
    case "$pair" in "$1="*) echo "${pair#*=}"; return 0 ;; esac
  done
  return 1
}

echo
SUMMARY=""
WARNINGS=0

for g in $ADMIN_GROUPS; do
  # Reuse an existing group rather than creating a duplicate display name,
  # which Entra allows and which would then be ambiguous to configure.
  gid=$(group_lookup "$g")
  if [ -n "$gid" ]; then
    echo "Group $g already exists ($gid)"
  else
    gid=$(az ad group create \
      --display-name "$g" \
      --mail-nickname "$g" \
      --description "$(description_for "$g")" \
      --query id -o tsv)
    echo "Created group $g ($gid)"
  fi

  for m in $(members_for "$g"); do
    uid=$(user_id "$m")
    if [ "$(az ad group member check --group "$gid" --member-id "$uid" --query value -o tsv 2>/dev/null)" = "true" ]; then
      echo "    member $m already in the group"
    else
      az ad group member add --group "$gid" --member-id "$uid" >/dev/null
      echo "    added member $m"
    fi
  done

  # Without this the token carries no `groups` claim at all and the app reads
  # everybody as a non-admin, whatever the group says.
  for a in $(apps_for "$g"); do
    name=$(app_name "$a")
    current=$(az ad app show --id "$a" --query groupMembershipClaims -o tsv 2>/dev/null || echo "")
    if [ "$current" = "$CLAIM_VALUE" ]; then
      echo "    claim  $name already emits $CLAIM_VALUE"
    elif az ad app update --id "$a" --set groupMembershipClaims="$CLAIM_VALUE" 2>/dev/null; then
      echo "    claim  $name set to $CLAIM_VALUE${current:+ (was $current)}"
    else
      # Usually a permissions problem: setting this needs app ownership or
      # Application.ReadWrite.All. Keep going so the groups still get made.
      echo "    WARNING: could not set the groups claim on $name ($a)" >&2
      echo "             needs app ownership or Application.ReadWrite.All;" >&2
      echo "             or set it by hand: App registrations -> $name ->" >&2
      echo "             Token configuration -> Add groups claim -> Security groups" >&2
      WARNINGS=$((WARNINGS + 1))
    fi
  done

  SUMMARY="$SUMMARY$g=$gid"$'\n'
done

echo
echo "================================================================"
echo "Object IDs - put the matching one in each deployment's env:"
echo "================================================================"
printf '%s' "$SUMMARY" | while IFS='=' read -r name id; do
  [ -n "$name" ] || continue
  printf '  %-20s AZURE_AD_ADMIN_GROUP_ID="%s"\n' "$name" "$id"
done
cat <<'NOTES'

Add people to the group directly. The claim lists direct membership only, so
somebody who is only in a nested child group will not be an admin.

Membership is read at sign-in only: changes take effect the next time the person
logs in, and an existing session keeps its old role until it expires.

Entra drops the groups claim entirely, substituting a Graph pointer, once
somebody is in more than ~150 groups; the sign-in logs a warning and reads them
as not an admin. If that happens, switch CLAIM_VALUE to ApplicationGroup and
assign the group to the enterprise app (leave "Assignment required?" set to No,
or non-admins lose sign-in).
NOTES

[ "$WARNINGS" -eq 0 ] || { echo; echo "Finished with $WARNINGS warning(s) - see above." >&2; exit 1; }
