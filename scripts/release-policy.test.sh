#!/usr/bin/env bash
set -euo pipefail
policy="$PWD/scripts/release-policy.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
git -c user.name=test -c user.email=test@example.org commit -qm main --allow-empty
git update-ref refs/remotes/origin/main HEAD
git tag v1.0.0-beta.1
export GITHUB_EVENT_NAME=workflow_dispatch REQUEST_CHANNEL=stable REQUEST_PUBLISH=true
mkdir -p src/main
echo '[]' > src/main/update-keys.json
check() {
  echo "{\"version\":\"$1\"}" > package.json
  if output=$(bash "$policy" 2>&1); then
    [[ $2 != reject && $output == *"publish=$2" ]] || { echo "Unexpected success $1 $output"; exit 1; }
  else
    [[ $2 == reject && $output == *"::error::"* ]] || { echo "$output"; exit 1; }
  fi
}
check 1.0.0 reject
echo '["key"]' > src/main/update-keys.json
check 1.0.0 always
check 1.0.0-beta.1 reject
check 1.0.0-rc.1 reject
export GITHUB_EVENT_NAME=push GITHUB_REF=refs/tags/v1.0.0
check 1.0.0 always
check 1.0.1 reject
git -c user.name=test -c user.email=test@example.org commit -qm feature --allow-empty
check 1.0.0 reject
export GITHUB_REF=refs/tags/v1.0.0-beta.1
check 1.0.0-beta.1 reject
export GITHUB_REF=refs/tags/v1.0.0-beta.2
check 1.0.0-beta.2 always
export GITHUB_EVENT_NAME=workflow_dispatch REQUEST_CHANNEL=beta
check 1.0.0 reject
check 1.0.0-beta.0 reject
check 1.0.0-beta.2 always
export REQUEST_PUBLISH=false
check 1.0.0-beta.2 never
