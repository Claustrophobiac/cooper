#!/usr/bin/env bash
set -euo pipefail
fail() { echo "::error::$1" >&2; exit 1; }

version=$(node -p "require('./package.json').version")
number='(0|[1-9][0-9]*)'
base="$number\.$number\.$number"
if [[ $version =~ ^$base-beta\.[1-9][0-9]*$ ]]; then
  channel=beta
elif [[ $version =~ ^$base$ ]]; then
  channel=stable
else
  fail "Expected X.Y.Z or X.Y.Z-beta.N (N starts at 1)"
fi
tag="v$version"
publish=never
case "$GITHUB_EVENT_NAME" in
  push)
    [[ $GITHUB_REF == "refs/tags/$tag" ]] || fail "Tag must match $tag"
    publish=always
    ;;
  workflow_dispatch)
    [[ $REQUEST_CHANNEL == "$channel" ]] || fail "Version $version requires channel $channel"
    if [[ $REQUEST_PUBLISH == true ]]; then publish=always; fi
    ;;
  *) fail "Unsupported release event" ;;
esac

if [[ $publish == always ]]; then
  # Without a key, installed copies could not check later updates.
  [[ $(node -p "require('./src/main/update-keys.json').length") -gt 0 ]] || fail "No update key. Run npm run release:key first"
  if [[ $channel == stable ]]; then
    git merge-base --is-ancestor HEAD refs/remotes/origin/main || fail "Stable releases require a commit on origin/main"
  fi
  if git show-ref --verify --quiet "refs/tags/$tag"; then
    [[ $(git rev-parse "$tag^{commit}") == "$(git rev-parse HEAD)" ]] || fail "Tag belongs to a different commit"
  fi
fi
printf 'version=%s\ntag=%s\nchannel=%s\npublish=%s\n' "$version" "$tag" "$channel" "$publish"
