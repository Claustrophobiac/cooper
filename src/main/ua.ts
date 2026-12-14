// Keep the platform and Chromium version supplied by the running engine.
// Apply once before creating sessions so page scripts and HTTP agree.
export function browserIdentity(native: string): string {
  return native.replace(/ (?:Cooper(?:-?(?:Dev|Beta))?|Electron)\/\S+/gi, '')
}
