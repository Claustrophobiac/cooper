# Cooper

A browser where every click shapes your path.

[**Download Cooper for macOS, Windows, or Linux**](https://github.com/Claustrophobiac/cooper/releases/latest)

## Install Cooper

Open the [latest stable release](https://github.com/Claustrophobiac/cooper/releases/latest) and expand **Assets**. Download one file for your computer. You don't need Node.js or the source code.

| Computer | File to choose | How to install |
|---|---|---|
| Mac with Apple silicon (M-series) | Ends in `-arm64.dmg` | Open the DMG, drag Cooper to Applications, then open Cooper from there. |
| Mac with Intel processor | Ends in `-x64.dmg` | Open the DMG, drag Cooper to Applications, then open Cooper from there. |
| Windows (x64) | Starts with `Cooper-Setup-` and ends in `.exe` | Run the installer, then open Cooper from the Start menu. |
| Linux (Debian / Ubuntu, x64 or arm64) | Ends in `-amd64.deb` or `-arm64.deb` | Install with `sudo apt install ./Cooper-*.deb` (or open in Software), then launch Cooper from your apps menu. |
| Linux (Fedora / RHEL / openSUSE, x64 or arm64) | Ends in `-x86_64.rpm` or `-aarch64.rpm` | Install with `sudo dnf install ./Cooper-*.rpm`, then launch Cooper from your apps menu. |
| Linux (Universal AppImage, x64 or arm64) | Ends in `-x86_64.AppImage` or `-arm64.AppImage` | Make executable (`chmod +x Cooper-*.AppImage`) and run it directly. |

On a Mac, check **Apple menu → About This Mac** for the chip or processor. You can skip the ZIP, `.blockmap`, and `.yml` files.

**First launch** — The v0.1.33 Mac builds are ad hoc signed and lack Apple notarization. The Windows installer is unsigned. Your system may warn you or block the app.

## How Cooper works

Each page has its own history. The sidebar shows how you reached it, so you can return to a parent and explore another branch.

```
Japanese Green Teas        ← path (type here to start one)
└ Japanese Green Tea   Wikipedia
   ├ Matcha            Wikipedia
   │  └ Sencha         Wikipedia
   └ Gyokuro           Wikipedia   ← you selected the parent and branched
```

## Run from source (development)

```sh
npm install
npm run dev        # hot-reloading dev build
npm test           # path engine unit tests
npm run typecheck
npm run build && node scripts/navigation-smoke.cjs  # isolated Electron navigation checks
```

## Desktop versions

Use **Cooper** for everyday browsing, or **Cooper Beta** to test upcoming builds
with the same paths, pins, spaces, preferences, passwords, extensions and site sessions.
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

Use the [Cooper Release skill](.agents/skills/cooper-release/SKILL.md) to prepare a candidate.
Local builds write to `release/` or `release-beta/`. For a CI preview, run Release
with **Publish** off and a matching package version.

A pushed tag must match the package version. A tag such as `v0.2.0-beta.1` publishes
a prerelease. A stable tag such as `v0.2.0` must point to a commit on `origin/main`.
After the builds pass, approve the **stable** deployment in GitHub Actions.
Keep required reviewers enabled under Settings → Environments → stable.
Manual publishing follows the same checks and creates a missing tag at the built commit.
Use a new version for each release. Never reuse a published version.

## How paths behave

| Action | Result |
|---|---|
| `+` / ⌘T | New Path. The empty row is the address bar |
| Click a link | Opens a child for a new destination by default |
| ⌘-click / middle-click | Adds a child node in the background. It stays unloaded, but its title and icon are fetched right away |
| Ctrl+Tab / Ctrl+Shift+Tab | Tap to return to the previous page or pin in this profile. Hold Ctrl and press Tab to browse recent pages, add Shift to reverse, release Ctrl to switch, or press Esc to cancel |
| ⌘[ / ⌘] | Back / Forward within the active page only |
| Select the parent, then follow another link | Creates a sibling branch |
| ⌘L | Changes the current node's page in place |
| ⌘W / × | Closes the page; its oldest child takes its place, so closing a path's top page keeps the path |
| ⌥⌘W / ⌥-click × | Closes the page and its whole branch |
| Drag a page onto another page | Moves it, with its branch, under that page, in any path |
| Drag a path's top page onto another path's top edge | Reorders paths. A lower page dropped there becomes a new path at that spot; the open space below the paths means "last" |
| Middle-click a page in the sidebar | Unloads it to free memory, even the page on screen (click it or ⌘R to reload) |
| ⇧⌘T / toast "Undo" | Reopens the last closed page or path |
| Double-click a page in the sidebar | Edits its address in place |
| Right-click a page → Rename Path… | Names its path. Clear the name to go back to auto-naming |
| ⌘S | Toggles the sidebar. When hidden, hover the left edge to peek |
| ⌘K | Searches every page in every path and space |
| ⌘F / ⌘G | Find in page / next match |
| ⌘+ / ⌘- / ⌘0 | Zoom, remembered per site |
| Download button (bottom-right) | Lists downloads: click to open, ⌥-click to show in Finder. Opens by itself when a download starts |
| ⌘, | Settings: search engine, where outside links open, sign-in sites, downloads |
| ⌃1–9 / ⌃⌘N | Switch space / new space. Right-click a space for more |

In Settings → Browsing → Links within a website, choose **Add to path** or **Stay on same page**. Set an exception from the page’s right-click menu and review or remove it in **Website exceptions**. Settings affect future links. Pins keep their own navigation and offer **Open in New Path**.

Cooper opens ordinary destination links and recognizable GET searches independently, including links on sites that update without a full reload. Following an ancestor or direct child returns to that page. Filters, timestamps, search refinements, redirects and ambiguous script changes stay in place. Recognized sign-in and checkout steps remain together while you switch pages. Use **Cancel and Return** from the sidebar page menu to abandon a flow.

Back, Forward and swipe gestures stay within the current page. When Cooper automatically unloads a page, it keeps eligible history URLs and titles in memory for that session. It excludes recognized authentication and payment steps and omits serialized form state.

In Settings → General → Memory usage, choose Memory Saver, Balanced (default), or Performance. Cooper uses system memory, recent visits and path activity to decide which inactive pages to unload. Unloaded pages keep their URL, title and favicon and reload when opened. Right-click a page and choose **Keep Loaded** to exempt it from automatic unloading.

Balanced and Performance can prefetch public HTML after a brief hover over an automatically unloaded page. Manually unloaded pages wait for you to open them.

## Architecture

```
src/
  shared/   types + URL helpers used by every process
  main/     Electron main process
    paths.ts   the path model (pure, unit-tested)
    store.ts    SQLite persistence (node:sqlite, no native modules)
    index.ts    window, page views, navigation → node rules, menu
  preload/  window.cooper bridge for the sidebar
  renderer/ sidebar UI (React + Motion)
```

The window is an Electron `BaseWindow`. The sidebar is one `WebContentsView`, and each live page is another, inset on the right.

## Roadmap

- [x] Path tree, branching, close/undo, unloading, persistence
- [x] Spaces (switcher at the bottom left, slide switching, opt-in isolated sessions)
- [x] ⌘K search across every path, auto-collapse inactive paths
- [x] Find in page, downloads, zoom, settings, sidebar resize + peek, scroll restore
- [x] Ad and tracker blocking (Ghostery), Chrome Web Store extensions in every space (Bitwarden works; 1Password needs native messaging, not supported)
- [x] macOS, Windows, and Linux builds (AppImage, `.deb`, `.rpm`)
- Later: split view, sync

MIT licensed.
