# Cooper

A browser where every click continues a trail.

There are no tabs. Each link you follow becomes a child of the page you came from, so the sidebar shows the whole path you took and nothing gets forgotten.

```
Japanese Green Teas        ← trail (type here to start one)
└ Japanese Green Tea   Wikipedia
   ├ Matcha            Wikipedia
   │  └ Sencha         Wikipedia
   └ Gyokuro           Wikipedia   ← you went back and branched
```

## Run

```sh
npm install
npm run dev        # hot-reloading dev build
npm test           # trail engine unit tests
npm run typecheck
```

## How trails behave

| Action | Result |
|---|---|
| `+` / ⌘T | New trail. The empty row is the address bar |
| Click a link | Adds a child node and continues there |
| ⌘-click / middle-click | Adds a child node in the background |
| ⌘[ / ⌘] | Back to the parent / forward to the most recent child. Never deletes |
| Back, then click elsewhere | Creates a sibling branch |
| ⌘L | Changes the current node's page in place |
| ⌘W / × | Closes the page and its branch |
| ⌥⌘W / ⌥-click × | Closes only the page and moves its children up |
| ⇧⌘T / toast "Undo" | Reopens the last closed page or trail |
| Double-click a trail title | Renames it. Clear the name to go back to auto-naming |
| ⌘S | Toggles the sidebar |

A node is created for a link click or form submit to a new document. Redirects merge into the final page. `#hash` and SPA route changes update the same node. Real popups (OAuth, payments) open as popup windows.

Only the visible page and the 3 most recently visited pages stay loaded. Every other node keeps its URL, title and favicon, and reloads when you click it.

## Architecture

```
src/
  shared/   types + URL helpers used by every process
  main/     Electron main process
    trails.ts   the trail model (pure, unit-tested)
    store.ts    SQLite persistence (node:sqlite, no native modules)
    index.ts    window, page views, navigation → node rules, menu
  preload/  window.cooper bridge for the sidebar
  renderer/ sidebar UI (React + Motion)
```

The window is an Electron `BaseWindow`. The sidebar is one `WebContentsView`, and each live page is another, inset on the right.

## Roadmap

- [x] Trail tree, branching, close/undo, unloading, persistence
- [ ] Spaces (bottom indicator, slide switching, opt-in isolated sessions)
- [ ] ⌘K search across every trail, date headers, auto-collapse inactive trails
- [ ] Native ad blocking, Chrome extensions, password manager
- [ ] Find in page, downloads, zoom, settings
- Later: drag nodes between trails, split view, auto-update, Windows/Linux builds, sync

MIT licensed.
