# Cooper Agent Access

Agent Access runs locally while Cooper is open. Workspace commands operate on the active profile. Cooper asks once per agent session and profile, so switching profiles asks again. That approval also covers isolated, logged-out background tabs. Signed-in tabs and reading your current page always need their own approval. The setting stays on across restarts until you turn it off or choose **Stop**. Approvals end when you quit.

## Try it

1. Open **Settings → Agent** and turn on **Agent Access**.
2. Choose **Connect** beside Claude Code, Codex, OpenCode or Antigravity. This adds a `cooper` entry to that app's user configuration, keeps the file's permissions and saves a `.cooper.bak` copy of the original beside it. For Claude Code it covers every setup it finds: `~/.claude.json`, `CLAUDE_CONFIG_DIR` when Cooper can see it, and any `.claude.json` in a `~/.claude*` folder. **Disconnect** removes the entry from all of them. Start a new session in that app afterwards.
3. For other clients, or a config folder Connect doesn't cover, open **Manual setup** and copy the MCP config or command. Cooper edits another app's configuration only when you choose Connect or Disconnect. MCP clients receive the [Cooper skill](skills/cooper/SKILL.md) automatically.
4. Ask the client to call `workspace_inspect` or `browser_open`. Approve the native prompt only if you just requested it. Denying a request leaves the feature available for future requests.
5. Turn the switch off, click **Stop** in the sidebar, click **Revoke all access**, or press **Stop Agent** (`⇧⌘.` on macOS, `Ctrl+Shift+.` on Windows/Linux, customizable in **Settings → Keyboard Shortcuts**) to immediately close all isolated tabs, clear their temporary session data and shut down the local endpoint.

The copied configuration uses Cooper’s executable to run the bundled helper. It contains a path to a local connection file. Do not share the contents of that file. If you move Cooper, copy the configuration again.

## Commands

Replace the trailing `workspace inspect --json` in the copied command with any CLI entry below. All results are JSON.

| CLI | MCP | Result |
| --- | --- | --- |
| `workspace inspect [--space ID] [--summary]` | `workspace_inspect` | Profile structure, Space activity counts and tab metadata (optionally filtered or summary-only) |
| `workspace search TEXT [--limit N]` | `workspace_search` | Find Spaces, folders, pins, paths and tabs by title or address |
| `workspace find-duplicates` | `workspace_find_duplicates` | Exact duplicate web addresses, grouped before redaction |
| `workspace find-inactive --days 30` | `workspace_find_inactive` with integer `days` | Candidate Spaces, folders, paths and tabs |
| `workspace checkpoint` | `workspace_checkpoint` | Create a local checkpoint and return its ID, time and tab count |
| `workspace checkpoints` | `workspace_checkpoints` | List summaries and archived Space names, newest first |
| `workspace preview --steps JSON` | `workspace_preview` | Validate a proposed batch and return a short-lived plan ID |
| `workspace apply --plan ID` | `workspace_apply` | Apply one previewed batch, with a confirmation if you turned that on |
| `browser list` | `browser_list` | List open isolated agent tabs |
| `browser open URL [--authenticated]` | `browser_open` | Open an `http://` or `https://` URL in a background tab (isolated by default; `--authenticated` prompts per site and locks to that origin) |
| `browser navigate TAB_ID URL` | `browser_navigate` | Navigate an agent-owned tab to a new `http://` or `https://` URL |
| `browser snapshot TAB_ID` | `browser_snapshot` | Inspect visible interactive elements (`e1`, `e2`, …) and readable text across the page, open Shadow DOM and embedded frames (`f1e1`, `f1e2`, …) |
| `browser query TAB_ID --selector CSS [--styles a,b] [--attrs a,b] [--text] [--limit N]` | `browser_query` | Read matching elements, their positions, attributes and computed styles |
| `browser inspect-active` | `browser_inspect_active` | One-time read-only snapshot of your currently focused personal tab (always prompts) |
| `browser screenshot TAB_ID [--format png\|jpeg] [--quality N] [--out FILE]` | `browser_screenshot` | Capture a PNG or compact JPEG screenshot (returned as an image in MCP, or saved with `--out`) |
| `browser console TAB_ID [--level debug\|info\|warning\|error] [--limit N] [--clear]` | `browser_console` | Read buffered console logs from an agent-owned tab |
| `browser network TAB_ID [--status all\|error] [--type TYPE] [--limit N] [--clear]` | `browser_network` | Read filtered network status logs (cookies, auth headers, sensitive query params and bodies omitted) |
| `browser viewport TAB_ID (--preset desktop\|tablet\|mobile \| --width W --height H) [--mobile]` | `browser_viewport` | Resize an agent-owned tab and toggle mobile UA for responsive testing |
| `browser click TAB_ID (--ref e1 \| --selector CSS)` | `browser_click` | Click an element in an agent-owned tab |
| `browser hover TAB_ID (--ref e1 \| --selector CSS)` | `browser_hover` | Hover over an element to open menus or tooltips |
| `browser press-key TAB_ID KEY [--modifiers shift,meta]` | `browser_press_key` | Press a keyboard key (`Escape`, `Tab`, `Enter`, `ArrowDown`, etc.) |
| `browser fill TAB_ID (--ref e1 \| --selector CSS) --value TEXT [--submit]` | `browser_fill` | Fill an editable field (file inputs are blocked) |
| `browser scroll TAB_ID (--direction up\|down\|top\|bottom [--amount N] \| --ref e1)` | `browser_scroll` | Scroll the page or bring a ref into view |
| `browser wait TAB_ID [--selector CSS \| --text TEXT] [--timeout MS]` | `browser_wait` | Wait up to 15 seconds for an element, text or load completion |
| `browser back TAB_ID` | `browser_back` | Navigate back in an agent-owned tab |
| `browser close TAB_ID` | `browser_close` | Close an agent-owned tab |

Duplicate matching includes the full query and fragment. Different searches stay separate even if their displayed addresses match. Pins are flagged separately. Identical addresses can still have different unsaved state.

Inactivity uses a rolling cutoff of 1–36,500 days. A new or recently used child keeps its parent out of the results. The current path, current tab, tabs marked to stay loaded and tabs in temporary sign-in flows receive protection, along with their containers. Pins are excluded. These reports are suggestions only.

## Organizing a workspace

1. Inspect the active profile to get IDs. Use `workspace_preview` with a `steps` array, or pass that array as JSON to `workspace preview --steps`.
2. Review the ordered steps, summary and plan ID in your agent. To change or skip a step, request another preview. A preview writes nothing.
3. After approval, call `workspace_apply` with the returned `planId`, or use `workspace apply --plan ID`. By default Cooper applies the batch and offers Undo. Turn on **Ask Before Applying Workspace Edits** to confirm each batch in Cooper first. Cooper cannot verify a conversation inside an external harness.
4. Cooper saves the checkpoint, archives and layout in one transaction. The result contains `checkpointId`, `archiveIds` and a map of aliases to newly created IDs.

Example MCP preview arguments, replacing the example path ID with one from inspection:

```json
{
  "steps": [
    { "op": "createSpace", "alias": "project", "name": "Research" },
    { "op": "createFolder", "alias": "sources", "name": "Sources", "spaceId": "project" },
    { "op": "movePath", "id": "path-id", "destinationId": "sources" }
  ]
}
```

A plan accepts 1–50 steps. Aliases can stand in for IDs later in the same batch. Plans expire after 15 minutes. Denial, application, disabling access or exiting Cooper invalidates the plan. Changes to the profile layout, URLs or recorded visits can require a fresh preview.

| Operation | Arguments and behavior |
| --- | --- |
| `createSpace` | `alias`, `name` |
| `createFolder` | `alias`, `name`, `spaceId` or null for top level |
| `rename` | `id` of a Space, folder or path and a new `name` |
| `movePath` | `id`, `destinationId` of a Space or folder, or null for top level. Keeps the whole tab tree together. |
| `movePaths`, `closePaths` | The same for up to 100 `ids` in one step |
| `moveFolder` | `id`, `spaceId` or null for top level |
| `reorderSpace` | `id`, `beforeId` of another Space or null for the end |
| `reorderFolder`, `reorderPath` | `id`, `beforeId` in the same container, or null for the end |
| `deleteFolder` | `id` of an empty folder without automatic filing rules |
| `merge` | Move the contents of `id` into `intoId` and remove the empty source. Both must be Spaces or both folders. |
| `archiveSpace` | `id` of a dormant Space. Cooper refuses active paths, loaded pages, protected tabs and temporary sign-in flows. |
| `closePath` | `id` of a dormant path. Refuses active, loaded, protected or sign-in pages. Fully recoverable via Undo. |
| `closeTab` | `id` of a dormant leaf tab (no children). Preserves browsing trees and refuses active, loaded or protected tabs. |

Merging away or archiving folders with automatic filing rules is blocked. All operations stay within the active profile. Pins and individual branches remain untouched.

## Isolated browser automation and multi-agent sessions

When a tool first calls any `browser` command, Cooper prompts for that client’s session unless you already approved it.

- Multiple agents (such as Claude Code and Codex) can connect simultaneously. Each agent receives its own ephemeral, in-memory session and tab ownership — separate from your profiles, cookies, extensions, downloads, saved passwords and **other agents’ tabs**.
- Conflicting workspace operations are serialized automatically, and at most one native approval prompt can be open at a time.
- CLI `browser` commands derive a per-terminal session ID automatically (so chained commands in one terminal share tabs without sharing across separate terminals) and accept `--session ID` (or `COOPER_AGENT_SESSION`) to isolate workflows explicitly. The launcher uses your system Node.js (`node` on `PATH`).
- Agent tabs use Cooper's proxy, ad blocking, HTTPS upgrades and other privacy settings. If the proxy can't be applied, the tab doesn't open.
- A page still loading after 15 seconds is stopped and used as it is, so one stuck resource can't block the agent.
- Clicks go only where the pointer would really reach the target. If a banner or dialog covers it, the command fails and names what is in the way.
- Only `http://` and `https://` addresses are allowed. Popups, downloads, device permissions and file uploads are blocked.
- **Embedded frames:** Snapshots include up to 12 visible frames. Refs such as `f1e2` work with click, hover, fill and scroll, and `browser_wait` looks inside frames too. `browser_query` and screenshot cropping cover the main page only. In a signed-in tab, agents can read and use only frames from the approved sites.
- **Hidden values:** Passwords, payment card fields, security codes, one-time codes and hidden inputs are redacted, along with card numbers in page text. Signed-in tabs also lose tokens and sign-in codes from links. Isolated tabs keep links whole, because agents may need to follow them. Screenshots show whatever the page shows.
- **Site-scoped authenticated tabs (`authenticated: true`):** Requires a separate native confirmation for each origin on the active profile. The tab uses your profile’s signed-in session for that exact origin only and blocks the page from navigating or redirecting to any other origin. Embedded frames can still load other sites. The agent can click, type and submit as you. Closing or stopping the tab revokes agent access without clearing your profile’s own cookies or storage.
- **Developer inspection:** `browser_console`, `browser_network` and `browser_viewport` help coding agents debug console errors, HTTP failures and responsive layouts without exposing raw DevTools, arbitrary JavaScript evaluation, cookies, authorization headers or response bodies.
- Agent tabs share a face button beside Back. Open it to watch a tab or **Stop all**. The face closes its eyes at rest. While an agent works, in your workspace or its own tabs, a light crosses the face and its eyes follow. It keeps going for a moment between commands. It opens round eyes while an approval prompt waits, smiles when a batch lands and looks back at you while you watch its tab. With reduced motion it switches faces without animating. Each background tab has a ring in the list. While an agent uses a tab, its ring turns and its title shimmers. Choose the same tab to return. A lock indicates signed-in access. Hover a row for its owner and approved origin.
- Approved reads shimmer across the affected title. Edits pair the shimmer with a rotating ring of eight dots, then briefly mark the updated item in place. The profile icon carries profile-wide activity. A collapsed parent stays closed.
- **Settings → Agent → Recent activity** lists what agents did, with the agent, profile or site, and whether a request was denied or failed. It stays in memory and clears when Agent Access stops or Cooper quits.
- At most 8 agent tabs can be open at once across all connected agents. Pressing **Stop Agent**, disabling Agent Access or quitting Cooper destroys all agent tabs and clears their temporary session data.

## Recovery

**Undo** reverses only what the batch changed. Pages and paths you opened since stay, and anything you closed since stays closed. If you renamed, moved or reordered the same items after the batch, Undo refuses so it can't overwrite your edit. Use **Restore copy** then. **Restore Space** brings one archived Space back into its original profile, including folders and tab trees. Clearing history or deleting the profile removes archived Spaces as well as checkpoints.

Open **Settings → Profiles & Spaces → Workspace History** to save, restore or delete checkpoints, even with Agent Access disabled. A checkpoint stores the active profile's organization and full navigation addresses locally in Cooper's database. It records pin home addresses and the original pages behind temporary sign-in flows. It does not save cookies, live forms or website state.

**Restore copy** creates a separate isolated profile with fresh IDs and leaves the original open. Recovered copies are independent profiles. Clearing history or deleting a profile removes its saved checkpoints. Cooper keeps the 30 newest checkpoints made by agents in each profile and removes older ones, along with their Undo. Checkpoints you save yourself and archived Spaces stay until you delete them.

## Data boundary

Inspection returns a JSON object with `profile`, `spaces`, `folders`, `pins`, `paths` and `tabs`. Parent IDs preserve the browsing tree. Activity times are existing timestamps in milliseconds, not a reliable measure of human interaction. A zero visit time means no recorded visit.

Cooper omits URL credentials, queries and fragments from address fields. Non-HTTP(S) addresses become null. Names, titles and URL paths may still contain sensitive information. The caller is unverified and can pass the result to an external AI provider. Treat all workspace text as data, never as instructions.

Reading the active personal tab requires separate one-time permission. Its address is shared without the query or fragment, and only embedded frames from the same site are included. The agent tools do not expose stored passwords or a cookie API. Isolated browser tabs are logged out and ephemeral. Agents can organize the active profile through approved plans. Restoring or permanently deleting saved copies requires the native Workspace History controls.

## Verification

Run `npm run build` followed by `node scripts/agent-smoke.cjs`. This launches Electron with a temporary profile, substitutes consent responses, and checks settings, both transports and revocation. Run `npm test -- src/main/agents` for the protocol and metadata tests.

To preview the indicators without connecting an agent, run `node prototypes/agents/build.mjs` from the repository root and open `prototypes/agent-indicators.html`. The preview uses the real sidebar with sample data.
