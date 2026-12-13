/** Keep each physical key separate, including named keys such as Ctrl and Tab. */
export function ShortcutHint({ keys, label }: { keys: string[]; label: string }) {
  if (!keys.length) return null
  return (
    <span className="shortcut-hint">
      <span className="shortcut-keys">
        {keys.map((key, i) => (
          <kbd key={i} className={key.length > 1 ? 'named-key' : undefined}>{key}</kbd>
        ))}
      </span>
      {label}
    </span>
  )
}
