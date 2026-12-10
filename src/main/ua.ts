/**
 * Strips the Electron and app product tokens from Electron's default User-Agent
 * so sites see standard Chrome. Otherwise apps like WhatsApp Web (which misread
 * `cooper/0.1.0` as Opera 0.1) and Google Sign-In reject the browser.
 */
export function chromeUserAgent(raw: string): string {
  return raw
    .replace(/(\(KHTML, like Gecko\))\s+.*?(?=Chrome\/)/, '$1 ')
    .replace(/\s+Electron\/\S+/g, '')
}
