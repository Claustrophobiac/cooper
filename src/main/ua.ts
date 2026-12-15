// Keep the platform and Chromium version supplied by the running engine.
// Default identity for page scripts and HTTP, except Google Accounts requests.
export function browserIdentity(native: string): string {
  return native.replace(/ (?:Cooper(?:-?(?:Dev|Beta))?|Electron)\/\S+/gi, '')
}

export const GOOGLE_ACCOUNTS = 'https://accounts.google.com/'

// Google can reject the Chrome-style identity after email submission.
// Electron supplies canonical URLs. The trailing slash excludes lookalike hosts.
export function restoreGoogleUserAgent(url: string, headers: Record<string, string>, native: string): boolean {
  if (!url.startsWith(GOOGLE_ACCOUNTS)) return false
  for (const key in headers) {
    if (key.toLowerCase() !== 'user-agent') continue
    headers[key] = native
    return true
  }
  return false
}
