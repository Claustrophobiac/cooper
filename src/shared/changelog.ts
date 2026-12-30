import type { SettingsSection } from './types'

/**
 * Icons a highlight can show. These are names, not components, so this file stays free of React
 * and the release script can read it. SettingsView maps each one to a Cooper icon.
 */
export type ChangelogIcon =
  | 'sparkles'
  | 'folder'
  | 'lock'
  | 'shield'
  | 'bolt'
  | 'pip'
  | 'click'
  | 'window'
  | 'profile'
  | 'command'
  | 'agent'

export interface ChangelogHighlight {
  title: string
  body?: string
  icon?: ChangelogIcon
  /** Where in Settings the feature lives, for a "Show me" link. */
  link?: { section: SettingsSection; group?: string; row?: string }
}

/**
 * The release's card in the sidebar footer. Its picture is a screenshot of the feature, committed as
 * src/renderer/src/assets/whats-new/<version>.png (an optional <version>-dark.png is used in dark
 * mode). Each release gets its own space colony behind it.
 */
export interface ChangelogSpotlight {
  /** The card's first line, e.g. "Pinned tabs, reshaped." */
  headline: string
  /**
   * A release that only fixes and polishes what's there: the card uses the shared polish picture
   * (assets/whats-new/polish) instead of a screenshot, so none needs to be committed.
   */
  polish?: boolean
  /** The card shows the agent's face playing its states, so no screenshot is needed either. */
  agent?: boolean
}

export interface ChangelogEntry {
  /** Matches package.json, without a leading "v". */
  version: string
  /** ISO date, YYYY-MM-DD. */
  date: string
  /** Required for stable releases from 0.1.31 on (see scripts/build-release.mjs). */
  spotlight?: ChangelogSpotlight
  highlights: ChangelogHighlight[]
  /** Smaller changes. They start collapsed. */
  fixes?: string[]
}

/**
 * What's New, newest first. Add an entry before every release. A stable build won't run
 * without an entry for its version (see scripts/build-release.mjs).
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.1.41',
    date: '2026-12-25',
    spotlight: { headline: 'Harder to fool.', polish: true },
    highlights: [
      {
        icon: 'sparkles',
        title: 'Choose what each site can use',
        body: 'A new button at the bottom of the sidebar sets the microphone, camera, location and notifications for the site you’re on. Sites like WhatsApp can now ask for your microphone.',
        link: { section: 'privacy', group: 'Site permissions' }
      },
      {
        icon: 'window',
        title: 'See your recent pages',
        body: 'Hold Ctrl and press Tab to flip through pictures of the pages you used last. The pictures stay in memory and are never saved to your computer.'
      },
      {
        icon: 'bolt',
        title: 'Lighter when you step away',
        body: 'Pinned tabs you haven’t used for a while now go to sleep, and closed panels give their memory back. Cooper also waits until you point at a pin before loading it. Pins with an unsent draft or audio playing stay awake. For mail and chat, right-click the pin and choose Keep Loaded so notifications still arrive.',
        link: { section: 'general' }
      },
      {
        icon: 'window',
        title: 'See which site you’re on',
        body: 'Pop-up windows now start their title with the site’s real address. When a site fills your screen, Cooper tells you which one it is and how to leave.'
      },
      {
        icon: 'shield',
        title: 'Links can’t borrow your sign-ins',
        body: 'When a link takes you to another site in a new tab, Peek or a pin, Cooper now tells that site where you came from. It can then hold back the sign-ins it protects most.'
      },
      {
        icon: 'lock',
        title: 'A clear warning for unsafe connections',
        body: 'If a site can’t prove it’s the real one, Cooper stops and explains why, with a button to go back or close the tab.'
      },
      {
        icon: 'agent',
        title: 'Agent Access needs Node.js',
        body: 'It now runs with the Node.js on your computer instead of Cooper’s own copy. If your agents can’t connect, install it from nodejs.org.',
        link: { section: 'developer', group: 'Agent Access' }
      }
    ],
    fixes: [
      '⌘-click (Ctrl-click on Windows and Linux) now stays on the same page where a click would open a new one. Middle-click still opens links in the background.',
      'The sidebar player shows only media you can hear. Its rows stay in place, leave when playback ends, and stay hidden once you hide them, until you visit the tab.',
      'The sound icon on a path stays on through quiet parts of a video.',
      'Cooper won’t start if its app files were changed.',
      'A saved web page can only show pictures, styles and scripts from its own folder.',
      'The save password prompt has a new look and no longer blocks clicks below it.',
      'The password vault has a close button.',
      'On Mac, a swipe goes back or forward only once you lift your fingers.',
      'Pages Cooper darkens no longer get stuck in inverted colors.',
      'Undoing a browser import takes you back to a page instead of leaving a blank window.',
      'Deleted files are marked in the downloads list.',
      'Taking several tabs out of a folder keeps them in their Space.'
    ]
  },
  {
    version: '0.1.40',
    date: '2026-12-24',
    spotlight: { headline: 'A warmer welcome.', polish: true },
    highlights: [
      {
        icon: 'sparkles',
        title: 'A calmer welcome',
        body: 'Setting up Cooper is simpler. You see how paths look before you choose, pick a color and decide on ad blocking, one step at a time. To see it again, open Help › Welcome to Cooper from the menu.'
      },
      {
        icon: 'lock',
        title: 'A clear privacy policy',
        body: 'It says what stays on your computer and what Cooper connects to. You can find it at cooperbrowser.com.'
      }
    ]
  },
  {
    version: '0.1.39',
    date: '2026-12-24',
    spotlight: { headline: 'Updates you can trust.', polish: true },
    highlights: [
      {
        icon: 'shield',
        title: 'Every update is signed',
        body: 'From this version on, Cooper only installs an update that carries our signature. A fake one is refused, even if someone breaks into the page we publish on.'
      },
      {
        icon: 'lock',
        title: 'Extensions are checked first',
        body: 'Cooper adds or updates a Chrome Web Store extension only if its maker and the store both signed it. If anything in it was changed, it’s refused.'
      }
    ]
  },
  {
    version: '0.1.38',
    date: '2026-12-23',
    spotlight: { headline: 'Safer downloads, cleaner looks.', polish: true },
    highlights: [
      {
        icon: 'shield',
        title: 'Safer downloads',
        body: 'Downloads are now marked as coming from the internet, so macOS and Windows can check an app and warn you before it opens.'
      },
      {
        icon: 'sparkles',
        title: 'Pure white, pure black',
        body: 'Mono is a new profile tint with no color at all: white in light mode, black in dark mode.',
        link: { section: 'appearance', group: 'Light and dark', row: 'Profile tint' }
      },
      {
        icon: 'lock',
        title: 'Clearer extension prompts',
        body: 'Before you add an extension, Cooper tells you which websites it can read and change. Pressing Enter no longer adds it by accident.'
      },
      {
        icon: 'profile',
        title: 'Profiles stay separate',
        body: 'Move an open page to a profile with its own sign-ins and it reloads there, instead of staying signed in as the old one.'
      }
    ],
    fixes: [
      'Websites can no longer open an extension’s private pages.',
      'When a site asks for permission, pressing Enter blocks it instead of allowing it.',
      'Cooper no longer sends your cookies when it loads site icons and artwork.',
      'On Mac and Linux, Cooper checks that a downloaded update is complete and unchanged before opening it.',
      'Path text stays the same size when you use taller path rows.',
      'The fade above New Path looks right in the floating sidebar.'
    ]
  },
  {
    version: '0.1.37',
    date: '2026-12-23',
    spotlight: { headline: 'Important security fixes.', polish: true },
    highlights: [
      {
        icon: 'shield',
        title: 'Websites can no longer delete your files',
        body: 'A website posing as the Chrome Web Store could remove your extensions and delete folders on your computer. Only the real store can manage extensions now. This affected every version up to 0.1.36.'
      },
      {
        icon: 'lock',
        title: 'Extensions can’t control Cooper',
        body: 'Any extension could read your open tabs and sign-in cookies, change Cooper’s settings and save files to your computer. Now each one only gets the access it was given. Saved passwords weren’t exposed. If you added one you don’t trust, remove it.'
      },
      {
        icon: 'click',
        title: 'Cooper asks before opening another app',
        body: 'Websites could open other apps without asking. Now you choose each time.'
      },
      {
        icon: 'window',
        title: 'Saved web pages can’t read your documents',
        body: 'A web page opened from your computer could read your other files. Now it can only load what it needs to display, like pictures and styles.'
      }
    ],
    fixes: [
      'Updated the browser engine with the latest security fixes.',
      'You can report a security problem privately on Cooper’s GitHub page.',
      'The window opens in the appearance you chose, with no color fade at launch.'
    ]
  },
  {
    version: '0.1.36',
    date: '2026-12-23',
    spotlight: { headline: 'Calmer, clearer Settings.', polish: true },
    highlights: [
      {
        icon: 'sparkles',
        title: 'Settings you can undo',
        body: 'Spaces, site shortcuts and saved permissions share one simple list. Remove or move something and you have a few seconds to undo it.',
        link: { section: 'profiles' }
      },
      {
        icon: 'profile',
        title: 'Tune your profile’s color',
        body: 'With the Soft or Vivid tint, sliders let you set the exact color and strength for the profile you’re in.',
        link: { section: 'appearance', group: 'Light and dark', row: 'Profile tint' }
      },
      {
        icon: 'pip',
        title: 'Keep floating video inside Cooper',
        body: 'Turn off Show over other apps to hide the video while you use another app. It keeps playing, and comes back when you do.',
        link: { section: 'browsing', group: 'Video' }
      },
      {
        icon: 'click',
        title: 'Double-click to edit an address',
        body: 'Double-click a page in the sidebar to change its address in place. To rename a path, right-click it.'
      }
    ],
    fixes: [
      'Text sizes, corners and colors now match across the app.',
      'Error and warning text is easier to read, including failed downloads in light mode.',
      'YouTube remembers theater or default view after you restart Cooper.',
      'Turning off Agent Access tells you which agents and tabs it stopped.',
      'You can send feedback from About.',
      'The download percentage no longer gets cut off in a narrow sidebar while an update is waiting.'
    ]
  },
  {
    version: '0.1.35',
    date: '2026-12-22',
    spotlight: { headline: 'Your agents can use Cooper.', agent: true },
    highlights: [
      {
        icon: 'agent',
        title: 'Connect your agent',
        body: 'Claude Code, Codex, OpenCode and Antigravity can find your pages and tidy your paths when you ask. It’s off until you turn it on.',
        link: { section: 'developer' }
      },
      {
        icon: 'window',
        title: 'It works in its own tabs',
        body: 'Agents browse in separate, signed-out tabs. Click the face beside Back to watch one or stop them all.'
      },
      {
        icon: 'shield',
        title: 'You stay in charge',
        body: 'Cooper asks before an agent uses a profile or a site you’re signed in to. You can undo the changes it makes to your paths, and see what it did in Settings.'
      },
      {
        icon: 'sparkles',
        title: 'Settings and Downloads are pages',
        body: 'Each opens like a page with its own row in the sidebar. Switch away and come back to where you were, or close it with ⌘W.'
      }
    ],
    fixes: [
      'Settings are regrouped: Links within a website is now in Browsing, profile color in Profiles & Spaces, and memory in General.',
      'Link Peek shows how far a page has loaded.',
      'Removed the optional loading line at the top of pages. The sidebar already shows when a page is loading.',
      'Fixed the close button flickering when the quick actions appear beside a page in the sidebar.',
      'Fixed ⌘ getting stuck after a ⌘-click, which left the link hint following your cursor.',
      'The ⌘-click hint now says when a link will open in a new path.',
      'About shows your version and update status on one line.'
    ]
  },
  {
    version: '0.1.34',
    date: '2026-12-21',
    spotlight: { headline: 'Choose how links open.', polish: true },
    highlights: [
      {
        icon: 'click',
        title: 'Choose how links open during setup',
        body: 'The Welcome screen lets you choose whether links within a website branch into a path or open in the same tab.'
      },
      {
        icon: 'pip',
        title: 'Keep YouTube previews out of the sidebar',
        body: 'Hovering over thumbnails on Home or Search no longer adds a media player to the sidebar. Videos you open still get controls when you switch tabs, even when muted.'
      }
    ],
    fixes: [
      'Expanding a Link Peek from a pinned tab now opens a new path.',
      'Fixed a freeze when YouTube refreshed with ad blocking enabled.',
      'Cooper checks for a newer release before restarting to install an update.'
    ]
  },
  {
    version: '0.1.33',
    date: '2026-12-20',
    spotlight: { headline: 'New app icons. Graphite by default.', polish: true },
    highlights: [
      {
        icon: 'sparkles',
        title: 'Choose your app icon',
        body: 'Cooper wears a refreshed Graphite icon, with Chrome and Liquid alternatives you can pick anytime in Appearance settings or the command palette.',
        link: { section: 'appearance', group: 'App icon' }
      },
      {
        icon: 'window',
        title: 'Graphite by default',
        body: 'New profiles start in Graphite, and Graphite sits first across onboarding, Settings, and the command palette. Existing colorways stay untouched.',
        link: { section: 'appearance', group: 'Light and dark', row: 'Profile tint' }
      },
      {
        icon: 'click',
        title: 'Faster sidebar controls',
        body: 'Pinned tab actions appear immediately on hover or focus, bulk selection now floats as a compact pill, and the downloads pill shows live progress percentage.'
      }
    ],
    fixes: [
      'Clicking a floating video on macOS no longer pulls the main Cooper window to the front.',
      'Password manager extensions can now fill sign-in popups opened in Peek, and wildcard host grants match as expected.'
    ]
  },
  {
    version: '0.1.32',
    date: '2026-12-18',
    spotlight: { headline: 'Clearer settings. Live pinned tabs.', polish: true },
    highlights: [
      {
        icon: 'sparkles',
        title: 'Find settings at a glance',
        body: 'Shorter labels make settings easier to scan. Hover over an info icon or focus it with the keyboard for more detail.',
        link: { section: 'browsing', group: 'Searching' }
      },
      {
        icon: 'window',
        title: 'See unread counts on pinned tabs',
        body: 'Pinned tabs update their icons and show unread counts as sites change, so you can spot new activity without opening each tab.'
      }
    ],
    fixes: [
      'Notification sounds no longer take over the sidebar media player.',
      'Cooper and Cooper Beta now share a profile. You can use one at a time.',
      'Cooper retries extension setup when a background worker is slow to start.'
    ]
  },
  {
    version: '0.1.31',
    date: '2026-12-18',
    spotlight: { headline: 'Smoother floating video.', polish: true },
    highlights: [
      {
        icon: 'pip',
        title: 'Move floating video with more control',
        body: 'The player glides more smoothly when you let go. Cancel a drag to put it back, or press Shift and an arrow key to dock it to a screen edge.'
      },
      {
        icon: 'sparkles',
        title: 'See what changed',
        body: 'Open the What’s New card at the bottom of the sidebar to read the latest release notes, or dismiss it when you’re done.'
      }
    ],
    fixes: [
      'On macOS, closing a floating video shrinks and fades the player without bringing Cooper to the front.',
      'Downloads opens even when the list is empty.',
      'New Path now appears beside Close on subpaths, too.'
    ]
  },
  {
    version: '0.1.30',
    date: '2026-12-18',
    spotlight: { headline: 'Pinned tabs, reshaped.' },
    highlights: [
      {
        icon: 'sparkles',
        title: 'Pinned tabs, reshaped',
        body: 'Pinned tabs are now pills, and the one you’re on sits raised so you can find it at a glance.'
      },
      {
        icon: 'click',
        title: 'Reload or go back from the pin',
        body: 'Hover the pinned tab you’re on to reload it. If it has wandered off its pinned page, the pill splits into Back and Reload.'
      },
      {
        icon: 'folder',
        title: 'Drag a pin into your paths',
        body: 'Drop a pinned tab anywhere in the sidebar: between paths, into a folder, or under a page.'
      }
    ],
    fixes: [
      'Hovering a pin now says what a click will do, with its shortcut.',
      'A short dash under the favicon marks a pin that’s away from its pinned page.',
      'Sound and close icons in the sidebar and Downloads have more consistent line weights.'
    ]
  },
  {
    version: '0.1.29',
    date: '2026-12-18',
    highlights: [
      {
        icon: 'pip',
        title: 'Keep watching while you browse',
        body: 'Floating video has new controls and responds faster when you drag, resize or pause it. You can see the page underneath and click to bring it back.'
      },
      {
        icon: 'command',
        title: 'Edit a pinned address in place',
        body: 'Press ⌘L on a pinned tab to edit its address. Cooper also preloads frequently used pins when memory allows.'
      },
      {
        icon: 'sparkles',
        title: 'Choose your look',
        body: 'Graphite is the default for new profiles. Soft and Vivid are still available. You can pick a look when you first open Cooper.'
      },
      {
        icon: 'bolt',
        title: 'Updates install when you quit',
        body: 'Cooper prepares updates in the background so you can finish what you’re doing before you quit.'
      }
    ],
    fixes: [
      'Hover over a page in the sidebar to reveal quick actions.',
      'Swiping between profiles is more reliable and includes trackpad feedback on supported Macs.',
      'Fullscreen pages fill the screen and restore your previous window state on macOS.',
      'Extension popups stay anchored to the footer, and Proton Pass keeps a steadier size.'
    ]
  },
  {
    version: '0.1.28',
    date: '2026-12-17',
    highlights: [
      {
        icon: 'folder',
        title: 'When paths collapse',
        body: 'Settings now explains the default, “Not used today”, and how it differs from “Inactive paths”. Your saved choice stays the same.'
      }
    ]
  },
  {
    version: '0.1.27',
    date: '2026-12-16',
    highlights: [
      {
        icon: 'lock',
        title: 'Password managers in sign-in windows',
        body: 'Extensions like Proton Pass can now detect separate sign-in windows and suggest saved accounts there.'
      }
    ]
  },
  {
    version: '0.1.26',
    date: '2026-12-16',
    highlights: [
      {
        title: 'A sidebar that bounces at the ends',
        body: 'On a Mac, scrolling past the top or bottom of your paths with a trackpad now gives the native rubber-band bounce.',
        icon: 'sparkles'
      }
    ]
  },
  {
    version: '0.1.25',
    date: '2026-12-16',
    highlights: [
      {
        title: 'A quieter sidebar on YouTube Home',
        body: 'Hovering over thumbnails no longer opens the sidebar player. You can still control videos playing in the YouTube miniplayer.',
        icon: 'pip'
      }
    ]
  },
  {
    version: '0.1.24',
    date: '2026-12-16',
    highlights: [
      {
        title: 'Keep watching in the tab',
        body: 'Close a floating video and playback continues in its original tab.',
        icon: 'pip'
      },
      {
        title: 'New Path reveals the sidebar',
        body: 'When the sidebar floats, opening a new path brings it into view.',
        icon: 'window'
      }
    ],
    fixes: [
      'Link Peek dismisses more reliably and opens and closes faster.',
      'On macOS, the window controls move in sync with the sidebar.',
      'Active controls use solid icons, and folders and paths have new artwork.',
      'Space separation now uses a dropdown, leaving more room for its description.'
    ]
  },
  {
    version: '0.1.23',
    date: '2026-12-15',
    highlights: [
      {
        title: 'Springier Link Peek',
        body: 'Link Peek now pops in and out with a spring animation.',
        icon: 'sparkles'
      }
    ],
    fixes: [
      'Signing in with Google on macOS no longer shows a "This browser or app may not be secure" warning after entering your email.',
      'YouTube thumbnail previews no longer appear as playing media in the sidebar.'
    ]
  },
  {
    version: '0.1.22',
    date: '2026-12-15',
    highlights: [
      {
        title: 'Cooper for Linux',
        body: 'Cooper now ships for Linux (x64 and arm64) as an AppImage, .deb, and .rpm, with frameless floating window controls, a top-left Cooper menu, automatic updates, and default-browser setup.',
        icon: 'window'
      },
      {
        title: 'Polkit password verification',
        body: 'Unlocking Cooper Passwords on Linux now uses your desktop’s native Polkit prompt (including fingerprint support when configured).',
        icon: 'lock'
      }
    ],
    fixes: [
      'Linux browser import now detects Chromium, XDG_CONFIG_HOME, and Snap/Flatpak browser profiles.'
    ]
  },
  {
    version: '0.1.21',
    date: '2026-12-15',
    highlights: [
      {
        title: 'New icons across Cooper',
        body: 'Look for the circled down arrow to open Downloads and the filled left panel to toggle the sidebar. Menus, Settings and media controls now share the same rounded outlines.',
        icon: 'sparkles'
      },
      {
        title: 'Solid folder icons',
        body: 'The folder picker now uses solid icons that follow your theme. Your existing folder choices and emoji stay in place.',
        icon: 'folder'
      }
    ]
  },
  {
    version: '0.1.20',
    date: '2026-12-15',
    highlights: [
      {
        title: 'New path below any path',
        body: 'Hover a path and click + next to × to start a new path right below it, in the same folder or Space.',
        icon: 'folder'
      },
      {
        title: 'A tidier path menu',
        body: 'Right-click a path for page actions first, then page state, then organizing. Ad blocking, site compatibility and link handling now live under Site Settings.',
        icon: 'click'
      },
      {
        title: 'Quieter Windows updates',
        body: 'Updates download in the background and install the next time you restart Cooper.',
        icon: 'window'
      }
    ],
    fixes: [
      'New Path at the bottom of the sidebar now opens a path at the very top, outside any folder or Space, and stays visible while an empty path is waiting.',
      'While you type a new address, only the paths below it fade out.',
      'An empty new path shows a blank square until you click into it.',
      'Paths sit closer together, and nested rows highlight from their own indent.',
      'Space names in the sidebar are bold, and text across the app is a step heavier.'
    ]
  },
  {
    version: '0.1.19',
    date: '2026-12-15',
    highlights: [
      {
        title: 'Hard reload',
        body: 'Press ⌘⇧R on Mac or Ctrl+Shift+R on Windows, or choose View → Hard Reload, to reload a page without using cached files.',
        icon: 'command'
      }
    ],
    fixes: [
      'Reader Mode no longer has a default shortcut. Pick one in Settings → Keyboard & Mouse if you want it.'
    ]
  },
  {
    version: '0.1.18',
    date: '2026-12-15',
    highlights: [
      {
        title: 'Reader Mode',
        body: 'Choose View → Enter Reader Mode (⌘⇧R on Mac, F9 on Windows) to read articles in a clean, distraction-free layout set in Newsreader. Pick Paper, Sepia or Dark, adjust the text size, line spacing and width, and jump between sections with Contents. Cooper remembers where you left off and can always open a website in Reader Mode.',
        icon: 'sparkles'
      },
      {
        title: 'Launch extensions from the command palette',
        body: 'Search for an extension by name to open it, with its logo shown next to it.',
        icon: 'command'
      }
    ],
    fixes: [
      'Hover, click and scroll with the mouse in the Ctrl+Tab switcher.',
      'Rebuilt Blocking, Extensions and password manager settings as tidy lists with row menus and app icons.',
      'Restored the blurred background behind Link Peek.',
      'Smoother sidebar hide and show animation, and semibold space titles in the sidebar.'
    ]
  },
  {
    version: '0.1.17',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Cleaner update button in the footer',
        body: 'The update prompt now reads "Update" without an icon, and shrinks into a compact progress pill with a live percentage while downloading.',
        icon: 'sparkles'
      },
      {
        title: 'Better site compatibility out of the box',
        body: 'Cooper now uses a Chrome-style User-Agent, and Global Privacy Control and Do Not Track are opt-in for new profiles so fewer sites break.',
        icon: 'shield'
      }
    ],
    fixes: [
      'Enlarged sidebar chevrons, softened leaf dots, and matched row plus and close icon stroke weights.',
      'Kept sidebar drag-and-drop lines inside their rows so they are never clipped.'
    ]
  },
  {
    version: '0.1.16',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Calmer drag and drop in the sidebar',
        body: 'Dropping into a page, folder or space now tints it like a selection, lines show the exact depth a page will land, and a "New path" tile waits below your paths for the whole drag.',
        icon: 'click'
      },
      {
        title: 'Extensions at a glance',
        body: 'The extensions popover in the footer now shows your extensions as a grid of logos.',
        icon: 'sparkles'
      }
    ]
  },
  {
    version: '0.1.15',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Redesigned Auto-file Sites popover',
        body: 'Pick sites from one searchable checklist with keyboard navigation, path counts, and folder badges. Type a domain to add it, and toggle moving matching open paths when relevant.',
        icon: 'folder'
      }
    ]
  },
  {
    version: '0.1.14',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Site compatibility controls',
        body: 'Right-click a path to temporarily pause ad blocking, allow third-party cookies, use standard referrers, inspect page diagnostics, or reset a site’s data without changing your global settings.',
        icon: 'shield'
      }
    ],
    fixes: ['Normalized Cooper’s browser user-agent identity across release channels.']
  },
  {
    version: '0.1.13',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Pinned tabs fit your sidebar',
        body: 'Resize the sidebar to fit three to seven pinned tabs per row. Hover labels stay inside the sidebar, even near the edges.',
        icon: 'window'
      }
    ],
    fixes: ['Sidebar updates now send only the paths that changed when possible, reducing work for large profiles.']
  },
  {
    version: '0.1.12',
    date: '2026-12-14',
    highlights: [
      {
        title: 'A new About page',
        body: 'Shows the Cooper logo, update status and full build details, plus a Credits section with links.',
        icon: 'sparkles',
        link: { section: 'about' }
      },
      {
        title: 'Redesigned password manager',
        body: 'The password manager now matches Settings, with a sidebar, search and grouped details. Backup, restore and CSV import or export are under the More menu.',
        icon: 'lock',
        link: { section: 'passwords' }
      }
    ]
  },
  {
    version: '0.1.11',
    date: '2026-12-14',
    highlights: [
      {
        title: 'What’s New',
        body: 'You’re reading it. A dot lets you know when an update brings something new.',
        icon: 'sparkles'
      },
      {
        title: 'A more capable command palette',
        body: 'Run browser actions and find any setting by name, right from the palette.',
        icon: 'command'
      },
      {
        title: 'Animated page frame',
        body: 'The page glides between card and edge-to-edge modes.',
        icon: 'window',
        link: { section: 'appearance', group: 'Window' }
      }
    ],
    fixes: [
      'Bigger artwork in sidebar media players.',
      'Calmer colors in the Settings search field.',
      'Removed the New Space button from the sidebar footer.',
      'Smoother hover effects in Settings, the password vault and autofill menus.'
    ]
  },
  {
    version: '0.1.10',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Better right-click menus',
        body: 'Web pages have the standard right-click actions, and extension menu items work again.',
        icon: 'click'
      },
      {
        title: 'Smoother sign-ins',
        body: 'Sites that offer “Sign in with Google” and similar options now open a normal sign-in pop-up.',
        icon: 'lock'
      }
    ],
    fixes: [
      'The profile switcher at the bottom of the sidebar shows the profile’s color on macOS.',
      'Spacing below spaces in the sidebar now matches the spacing between them.',
      'Fixed a flash the first time a right-click menu opened.'
    ]
  },
  {
    version: '0.1.9',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Faster YouTube',
        body: 'Ad blocking does less work on busy pages like YouTube, so they stay responsive.',
        icon: 'bolt'
      },
      {
        title: 'Better floating video',
        body: 'Picture-in-Picture opens faster, animates more smoothly and lands in a better spot.',
        icon: 'pip',
        link: { section: 'browsing', group: 'Video' }
      }
    ],
    fixes: [
      'On Windows, the close button’s click area is smaller, so it’s harder to hit by accident.',
      'Added a small gap between media players stacked in the sidebar.'
    ]
  },
  {
    version: '0.1.8',
    date: '2026-12-14',
    highlights: [
      {
        title: 'Auto-filing',
        body: 'New paths go into folders automatically based on their website. Each profile has its own rules, and you can undo a filing.',
        icon: 'folder'
      },
      {
        title: 'Stronger password vault',
        body: 'The built-in password manager is better protected, lets you manage saved accounts and can make encrypted backups.',
        icon: 'lock',
        link: { section: 'passwords' }
      },
      {
        title: 'Ad filters stay up to date',
        body: 'Ad and tracker filters now refresh in the background.',
        icon: 'shield',
        link: { section: 'privacy' }
      }
    ],
    fixes: [
      'Updates are more reliable.',
      'Update and Downloads now sit together in the sidebar footer, and the footer no longer overlaps other items.',
      'Improved sidebar navigation.'
    ]
  }
]

/** The newest version with notes, or '' when there are none. */
export const LATEST_CHANGELOG_VERSION = CHANGELOG[0]?.version ?? ''

/**
 * The newest release's spotlight, with its place in the background cycle. The position counts
 * releases from the oldest, so a version keeps the same background as new ones are added.
 */
export function latestSpotlight(): {
  version: string
  headline: string
  polish: boolean
  agent: boolean
  cycle: number
} | null {
  const entry = CHANGELOG[0]
  if (!entry?.spotlight) return null
  return {
    version: entry.version,
    headline: entry.spotlight.headline,
    polish: !!entry.spotlight.polish,
    agent: !!entry.spotlight.agent,
    cycle: CHANGELOG.length - 1
  }
}

/** True when there are notes newer than the last ones the user opened. */
export function hasUnseenChangelog(lastSeen: string): boolean {
  return !!LATEST_CHANGELOG_VERSION && lastSeen !== LATEST_CHANGELOG_VERSION
}
