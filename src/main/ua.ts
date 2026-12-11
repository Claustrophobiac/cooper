export const WHATSAPP_ORIGIN = 'https://web.whatsapp.com/'

// WhatsApp rejects the Cooper product token. Keep Electron's native identity
// everywhere else, especially on Google sign-in.
export function adjustWhatsAppUserAgent(url: string, headers: Record<string, string>): boolean {
  if (!url.startsWith(WHATSAPP_ORIGIN)) return false
  for (const key in headers) {
    if (key.toLowerCase() !== 'user-agent') continue
    const original = headers[key]
    const adjusted = original.replace(/ Cooper\/\S+/i, '')
    if (adjusted === original) return false
    headers[key] = adjusted
    return true
  }
  return false
}
