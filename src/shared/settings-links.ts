import type { SettingsSection } from './types'

// These controls retain their existing editors, permissions and confirmation flows.
// A hidden or conditional row falls back to its containing group.
function link(section: SettingsSection, group: string, label: string, aliases = '', row = label) {
  return { section, group, label, aliases, row }
}

export const SETTINGS_LINKS = {
  defaultBrowser: link(
    'general',
    'Your browser',
    'Default Browser',
    'make default|system browser',
    'Default browser'
  ),
  importBrowser: link(
    'general',
    'Your browser',
    'Import Browser Data',
    'bring things over|migrate|import bookmarks|import history',
    'Import browser data'
  ),
  downloadsDir: link(
    'general',
    'Downloads',
    'Download Location',
    'download folder|downloads directory|save to',
    'Download folder'
  ),
  readerStyle: link('appearance', 'Reader Mode', 'Reader Appearance', 'reader font|reader theme|newsreader', 'Reader style'),
  readerOrigins: link('appearance', 'Reader Mode', 'Automatic Reader Mode', 'reader sites|reader websites'),
  profileColor: link(
    'profiles',
    'Current profile',
    'Profile Color',
    'change profile color|tint|hue|vividness',
    'Color'
  ),
  linkExceptions: link('browsing', 'Website exceptions', 'Website Exceptions', 'link exceptions|same site exceptions'),
  siteShortcuts: link('browsing', 'Searching', 'Site Shortcuts', 'keyword search|bangs|search shortcuts'),
  nativeSignIn: link('browsing', 'Sign-in sites', 'Use separate sign-in windows', 'login|oauth|popup|compatibility'),
  signInHosts: link('browsing', 'Sign-in sites', 'Sign-in Sites', 'sso|oauth|sign in sites|login hosts|detours', 'Treat these sites as sign-in'),
  zoom: link(
    'browsing',
    'Pages',
    'Sites with Custom Zoom',
    'site zoom|reset zoom overrides|per site zoom',
    'Default page zoom'
  ),
  adBlock: link('privacy', 'Blocking', 'Block Ads and Trackers', 'adblock|ad blocker|ad blocking|block ads|ghostery'),
  adBlockAllowlist: link(
    'privacy',
    'Blocking',
    'Ad Blocker Allowlist',
    'allowed sites|adblock exceptions|sites it’s off for',
    'Sites it’s off for'
  ),
  adBlockCustomFiltersEnabled: link(
    'privacy',
    'Blocking',
    'Use Custom Filter Rules',
    'enable custom filters|ublock origin|adblock plus'
  ),
  adBlockCustomFilters: link(
    'privacy',
    'Blocking',
    'Custom Filter Rules',
    'custom filters|adblock rules',
    'Use custom filter rules'
  ),
  filterLists: link('privacy', 'Blocking', 'Filter Lists', 'update filters'),
  blockThirdPartyCookies: link(
    'privacy',
    'Tracking & links',
    'Block Third-Party Cookies',
    'third party cookies|cross site tracking',
    'Block third-party cookies'
  ),
  stripTrackingParams: link(
    'privacy',
    'Tracking & links',
    'Remove Click Trackers From Links',
    'strip tracking parameters|utm|clean links'
  ),
  globalPrivacyControl: link(
    'privacy',
    'Tracking & links',
    'Global Privacy Control',
    'gpc|do not sell|do not share',
    'Tell sites not to sell or share your data'
  ),
  trimReferrer: link('privacy', 'Tracking & links', 'Trim Cross-Site Referrers', 'referrer|referer'),
  httpsFirst: link('privacy', 'Tracking & links', 'Try HTTPS First', 'https only|upgrade http'),
  allowNotifications: link(
    'privacy',
    'Site permissions',
    'Notification Requests',
    'notifications|allow notifications',
    'Allow notification requests'
  ),
  sitePermissions: link(
    'privacy',
    'Site permissions',
    'Site Permissions',
    'camera|microphone|location|geolocation|clipboard permissions',
    'Saved permissions'
  ),
  clearHistory: link(
    'privacy',
    'Browsing data',
    'History & Paths',
    'clear history|export history|clear browsing data'
  ),
  cookies: link('privacy', 'Browsing data', 'Cookies and Site Data', 'clear cookies|clear site data'),
  cache: link('privacy', 'Browsing data', 'Cached Images and Files', 'clear cache'),
  clearOnQuit: link('privacy', 'Browsing data', 'Clear Automatically on Quit', 'clear on exit|clear on quit'),
  proxy: link(
    'privacy',
    'Network & proxy',
    'Network Proxy',
    'proxy|socks5|pac url|proxy server|vpn',
    'Network proxy'
  ),
  webrtcIpProtection: link(
    'privacy',
    'Network & proxy',
    'Protect Local IP From WebRTC',
    'webrtc ip protection|ip leak'
  ),
  passwordManager: link(
    'passwords',
    'Password manager',
    'Password Manager',
    'password manager|password extension'
  ),
  vault: link(
    'passwords',
    'Your passwords',
    'Saved Passwords',
    'vault|password generator|import passwords|export passwords|password backup'
  ),
  offerSavePasswords: link('passwords', 'Your passwords', 'Offer to Save Passwords', 'save passwords'),
  autofillPasswords: link('passwords', 'Your passwords', 'Autofill Passwords', 'autofill passwords|password autofill'),
  passwordLockMinutes: link('passwords', 'Your passwords', 'Lock After Inactivity', 'vault timeout|password lock'),
  requireTouchIdToFill: link(
    'passwords',
    'Your passwords',
    'Verify Before Every Fill',
    'touch id|biometrics|device authentication'
  ),
  allowPasskeys: link('passwords', 'Your passwords', 'Offer Passkeys', 'webauthn|allow passkeys'),
  passwordNeverSaveHosts: link(
    'passwords',
    'Your passwords',
    'Never Save Passwords on These Sites',
    'never save passwords|password exceptions'
  ),
  autofillContactDetails: link(
    'passwords',
    'Filling in forms',
    'Autofill Contact Details',
    'contact autofill|autofill forms'
  ),
  contactProfile: link(
    'passwords',
    'Filling in forms',
    'Contact Profile',
    'contact details|name email phone address|postal code',
    'Autofill contact details'
  ),
  installedExtensions: link(
    'extensions',
    'Installed',
    'Installed Extensions',
    'manage extensions|reload extensions|extension permissions'
  ),
  extensionStore: link('extensions', 'Installed', 'Chrome Web Store', 'install extensions'),
  unpackedExtension: link('extensions', 'Installed', 'Unpacked Extension', 'load unpacked|developer extension'),
  agentAccessEnabled: link('developer', 'Agent Access', 'Agent Access', 'mcp|cli|claude|codex|opencode|antigravity|connect agent'),
  agentConfirmEdits: link(
    'developer',
    'Agent Access',
    'Ask Before Applying Workspace Edits',
    'confirm agent edits|agent undo|workspace approval'
  ),
  shortcuts: link(
    'shortcuts',
    'Paths, folders & spaces',
    'Edit Keyboard Shortcuts',
    'hotkeys|key bindings|assign shortcut'
  ),
  resetShortcuts: link('shortcuts', 'View & profiles', 'Reset Keyboard Shortcuts'),
  localData: link('about', 'Data & storage', 'Local Data Folder', 'database|storage|saved library')
}

export const SETTINGS_LINK_LABELS = Object.fromEntries(
  Object.entries(SETTINGS_LINKS).map(([id, item]) => [id, item.label])
) as Record<keyof typeof SETTINGS_LINKS, string>
