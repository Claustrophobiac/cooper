export interface ReaderStyle {
  theme: 'Paper' | 'Sepia' | 'Dark'
  font: 'Newsreader' | 'Georgia' | 'System'
  size: number
  spacing: number
  width: number
}

export interface ReaderOptions {
  style: ReaderStyle
  always: boolean
  progress: number
  fonts: Uint8Array<ArrayBuffer>[]
}

export function readerStyle(value?: Partial<ReaderStyle> | null): ReaderStyle {
  const number = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
  return {
    theme: value?.theme === 'Sepia' || value?.theme === 'Dark' ? value.theme : 'Paper',
    font: value?.font === 'Georgia' || value?.font === 'System' ? value.font : 'Newsreader',
    size: number(value?.size, 15, 32, 20),
    spacing: number(value?.spacing, 1.3, 2.2, 1.7),
    width: number(value?.width, 480, 920, 680)
  }
}

export function readerOrigins(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter((s): s is string =>
    typeof s === 'string' && /^https?:\/\//.test(s) && URL.parse(s)?.origin === s))]
}
