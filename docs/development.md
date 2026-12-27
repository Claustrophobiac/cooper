# Developing Cooper

## Run from source

```sh
npm install
npm run dev        # hot-reloading dev build
npm test           # unit tests
npm run typecheck
npm run build && node scripts/navigation-smoke.cjs  # isolated Electron navigation checks
```

### Timeless Sans

The app and site use Timeless Sans. Its license allows embedding but not a public repository,
so git ignores the files and a fresh checkout shows Inter instead. To add the font, copy
`TimelessSansVF.woff2` from [timeless.co](https://timeless.co) into `src/renderer/src/assets/fonts/`
and `site/assets/fonts/`. Release builds fetch it from the private `cooper-fonts` repository.

Pushing to `main` doesn't publish the site, because Cloudflare's copy wouldn't have the font.
Publish it from a checkout that does. The trimmed site font is in `cooper-fonts/site`.

```sh
npx wrangler pages deploy site --project-name cooper-browser --branch main
```

## Desktop versions

Use **Cooper** for everyday browsing, or **Cooper Beta** to test upcoming builds
with the same paths, pins, profiles, preferences, passwords, extensions and site sessions.
You can install both, but only one can use the profile at a time. Launch the other
app and choose Switch to save and reopen your workspace. Clear-on-quit settings
still apply. External links open in the running build. Update both apps before
switching. Older versions may need to be closed manually.
Packaged builds check for updates in the background and show an **Update** button
in the sidebar footer when ready. Local Mac builds use an ad hoc signature without
notarization; signed Mac builds auto-update in place, while unsigned Mac builds
open the release page to download the new DMG.

Use **Cooper Dev** for live changes. Run `npm run dev` or run `npm run launcher`
once and open the generated `dist/Cooper Dev.app`, `dist/Cooper Dev.lnk`, or `dist/Cooper Dev.desktop`.
The launcher needs this checkout and Node. Regenerate it if you move the checkout.
Source runs including `npm start` and `npm run preview` use the Dev profile and
keep automatic updates disabled.

Stable and Beta use the existing `Cooper` folder. Previous standalone `Cooper Beta`
profiles stay on disk and are not merged. Dev can run alongside either build and
uses `Cooper Dev`. These folders live under
`~/Library/Application Support` on macOS, `%APPDATA%` on Windows, or `~/.config` on Linux.

Gate new experiments with `featuresFor(channel)` in `src/shared/features.ts`.
Keep both channels on compatible Electron versions. Use additive database changes
with defaults, bump `schemaVersion` before migrating and keep experimental settings
in separate keys. Cooper saves the previous database as `cooper.db.pre-migration`
before a schema upgrade. This backup can contain browsing history and encrypted
passwords. It does not include Chromium session files.

After building, run `node scripts/profile-switch-smoke.cjs` on a desktop with
encrypted storage available to exercise cancellation and both directions of a switch.

### Build an installer

After `npm ci`, run `npm run typecheck` and `npm test`. Set the version in
`package.json` and the lockfile before a new release.

```sh
npm run dist:mac        # Stable Cooper: Apple Silicon & Intel DMGs + ZIPs
npm run dist:win        # Stable Cooper: Windows x64 NSIS installer
npm run dist:linux      # Stable Cooper: Linux x64 & arm64 AppImage, .deb, .rpm
npm run dist:beta:mac   # Cooper Beta: Apple Silicon & Intel DMGs + ZIPs
npm run dist:beta:win   # Cooper Beta: Windows x64 NSIS installer
npm run dist:beta:linux # Cooper Beta: Linux x64 & arm64 AppImage, .deb, .rpm
```

Use the [Cooper Release skill](../.agents/skills/cooper-release/SKILL.md) to prepare a candidate.
Local builds write to `release/` or `release-beta/`. For a CI preview, run Release
with **Publish** off and a matching package version.

A pushed tag must match the package version. A tag such as `v0.2.0-beta.1` publishes
a prerelease. A stable tag such as `v0.2.0` must point to a commit on `origin/main`.
After the builds pass, approve the **stable** deployment in GitHub Actions.
Keep required reviewers enabled under Settings → Environments → stable.
Manual publishing follows the same checks and creates a missing tag at the built commit.
Use a new version for each release. Never reuse a published version.

### Sign and publish a release

The workflow attests every build artifact with GitHub build provenance and leaves a draft.
Cooper only installs updates signed with a key that never goes on GitHub, so finish on the Mac
that holds it: `npm run release:sign -- v0.2.0`. It verifies every downloaded file's GitHub
attestation against `.github/workflows/release.yml` and the tag's commit (requires a current
`gh` CLI), checks every installer against the update files, signs those, then publishes after
you confirm.

`npm run release:key` makes the key, once. The private half goes in the macOS Keychain as
“Cooper Update Signing Key”. **Back it up in a password manager.** If it's lost, installed copies
can't update themselves again. The public half goes in `src/main/update-keys.json`.
To change keys, ship a release that lists both, signed with the old one.

## Architecture

```
src/
  shared/   types + URL helpers used by every process
  main/     Electron main process
    paths.ts    the path model (pure, unit-tested)
    store.ts    SQLite persistence (node:sqlite, no native modules)
    index.ts    window, page views, navigation → node rules, menu
  preload/  window.cooper bridge for the sidebar
  renderer/ sidebar UI (React + Motion)
```

The window is an Electron `BaseWindow`. The sidebar is one `WebContentsView`, and each live page is another, inset on the right.
