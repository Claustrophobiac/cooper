# Using Cooper

Shortcuts are shown for Mac. On Windows and Linux, use Ctrl in place of ⌘ and Alt in place of ⌥. You can change them in **Settings → Keyboard & Mouse**.

| Action | Result |
|---|---|
| `+` / ⌘T | New Path. The empty row is the address bar |
| Click a link | Opens a child for a new destination by default |
| ⌘-click a link | Does the opposite of a click: stays on the same page where a click would open a child. On websites set to **Stay on same page**, it opens the link like a middle-click |
| Middle-click a link | Adds a child node in the background. It stays unloaded, but its title and icon are fetched right away |
| Ctrl+Tab / Ctrl+Shift+Tab | Tap to return to the previous page or pin in this profile. Hold Ctrl and press Tab to browse pictures of your recent pages, add Shift to reverse, release Ctrl to switch, or press Esc to cancel |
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
| ⌘K | Searches your paths, history and the web in every profile, and runs commands |
| ⌘F / ⌘G | Find in page / next match |
| ⌘+ / ⌘- / ⌘0 | Zoom, remembered per site |
| ⌥⌘L | Opens Downloads. Click a file to open it, or ⌥-click to show it in Finder |
| ⇧-click a link | Opens it in Peek, a card over the page. Press Esc to close it, or ⌘O to add it to your path |
| ⌘, | Settings |
| ⌃1–9 / ⌃⌘N | Switch profile / new profile. Right-click a profile for more |

In Settings → Browsing → Links within a website, choose **Add to path** or **Stay on same page**. Set an exception from the page’s right-click menu and review or remove it in **Website exceptions**. Settings affect future links. Pins keep their own navigation and offer **Open in New Path**.

Cooper opens ordinary destination links and recognizable GET searches independently, including links on sites that update without a full reload. Following an ancestor or direct child returns to that page. Filters, timestamps, search refinements, redirects and ambiguous script changes stay in place. Recognized sign-in and checkout steps remain together while you switch pages. Use **Cancel and Return** from the sidebar page menu to abandon a flow.

Back, Forward and swipe gestures stay within the current page. When Cooper automatically unloads a page, it keeps eligible history URLs and titles in memory for that session. It excludes recognized authentication and payment steps and omits serialized form state.

In Settings → General → Memory usage, choose Memory Saver, Balanced (default), or Performance. Cooper uses system memory, recent visits and path activity to decide which inactive pages to unload. Unloaded pages keep their URL, title and favicon and reload when opened. Pinned tabs wait longer: 2 hours in Balanced, 30 minutes in Memory Saver, and until memory runs critically low in Performance. A sleeping pin can't notify you. Right-click a page or pinned tab and choose **Keep Loaded** to exempt it from automatic unloading.

Balanced and Performance can prefetch public HTML after a brief hover over an automatically unloaded page. Manually unloaded pages wait for you to open them.

Use the sliders button in the sidebar footer to view or change microphone, camera, location and notification permissions for the current site.
