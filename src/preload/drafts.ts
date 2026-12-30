type Field = HTMLElement & Partial<HTMLInputElement>

/** Searches and filters are easy to type again, so they don't hold a page in memory. */
function isSearch(field: Field): boolean {
  return field.type === 'search' || /^(?:searchbox|combobox)$/.test(field.getAttribute('role') ?? '') ||
    !!field.closest('[role="search"], search')
}

/**
 * Whether an edited field may still hold unsaved work. A field that has left the page counts:
 * the site may have kept what was typed, as a form with several steps does.
 */
export function holdsDraft(field: Field): boolean {
  if (isSearch(field)) return false
  if (!field.isConnected) return true
  if (field.isContentEditable) return !!field.textContent?.trim() || !!field.querySelector('img, video, audio, canvas')
  if (field.type === 'checkbox' || field.type === 'radio') return field.checked !== field.defaultChecked
  if (field.localName === 'select') return true
  return !!field.value && field.value !== field.defaultValue
}
