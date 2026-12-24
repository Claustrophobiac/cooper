---
name: cooper-release
description: Prepare, build, install or publish Cooper desktop releases, including local Cooper Beta previews with selected features, GitHub prereleases and stable updates. Use for release readiness and promotion from beta to stable.
---

# Cooper Release

## Choose the scope

- “Build a beta with Agent” means a local preview. Install or restart only when requested or already authorized. Keep the stable app intact.
- “Prepare” or “check” stops before publishing. A remote v-prefixed tag triggers publication. Never push one for a dry run.
- Publish only when requested for that channel. If unclear, clarify before publishing. Treat critical updates as opt-in.

## Select the source

Inspect git worktree list, status, origin/main, tags and GitHub releases. Report local-only changes that affect the build. Keep unrelated work intact. Use the actual worktree paths.
- For Agent, start with feature/agent-access. Include requested main changes in a temporary candidate branch. Compare overlapping edits before merging, especially uncommitted native helpers. For multiple features start from main and merge only selected branches. Keep beta version bumps on the candidate.
- For stable, prepare a PR against main with only approved changes. Include a user-facing entry in src/shared/changelog.ts. Never push directly to main. Publish from the exact reviewed commit after it lands on origin/main.
- Before remote builds, confirm the candidate contains the guarded release workflow and scripts/release-policy.sh. Older branches may still overwrite releases. Bring in the safeguards first.

## Prepare and verify

Choose an unused version newer than the channel's installed and published builds. Use X.Y.Z for stable or X.Y.Z-beta.N for beta, starting at 1 with a base above current stable. If stable overtakes a beta series, advance its base. Use npm version VERSION --no-git-tag-version on the candidate and inspect both package files. Keep unrelated changes out of release commits.

Run npm ci in a clean candidate checkout, bash scripts/release-policy.test.sh, npm run typecheck and npm test. For local previews use npm run dist:beta:mac (or win/linux). Verify the artifact version in release-beta/ and smoke-test the requested feature when installing. Preserve the previous app for rollback. Local stable builds use dist:mac, dist:win or dist:linux and release/.

## Publish and verify

Check the stable GitHub environment still requires a reviewer. Verify the intended SHA, channel, version and unused tag immediately before publishing. Push only the matching vVERSION tag at that SHA, or dispatch Release on the specific candidate ref with the matching channel and publish enabled. Use one trigger. For CI builds without publication keep publish disabled.

Follow the run. Stable publication waits for the owner's Review deployments action in GitHub Actions. Never approve on their behalf. The run then leaves a draft. The owner signs and publishes it on their Mac with npm run release:sign -- vVERSION. Never sign, read the signing key or publish the draft for them. Afterwards verify the release target, prerelease flag, installers for all three platforms and beta or latest updater manifests, each with its .sig. Report version, commit, checks, URL and any pending approval. If a run fails, check for a draft, existing release and tag before retrying. Never move a tag or replace published assets. Use a fresh version for changed builds.
