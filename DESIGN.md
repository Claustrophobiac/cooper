# Cooper design

How Cooper's interface is styled. Read it before adding or changing UI. The tokens are defined at the top of `src/renderer/src/styles.css`; that file is the source of truth for their values.

This covers the app's own interface in `src/renderer`. The marketing site (`site/`) and reader mode (`src/preload/reader.css`) have their own styles.

## Color

Most interface color derives from two values: `--h` (the active space's hue) and `--tint` (how strong it is). Use the tokens below so a surface follows the space, the colorway and dark mode.

| Token | Use |
|---|---|
| `--bg`, `--bg-deep` | Window and sidebar background |
| `--bg-page` | The page area: empty, Settings and Downloads. A touch darker than the sidebar |
| `--text` | Primary text |
| `--muted` | Secondary text |
| `--faint` | Tertiary text, such as counts |
| `--icon` | Icons at rest in the sidebar and footer |
| `--hover`, `--active` | Row and control fills. `--active` is also the resting fill of buttons |
| `--input-bg`, `--field-focus` | A field at rest and while typing |
| `--focus` | Keyboard focus rings and accents |
| `--surface-card` | Cards and groups of rows |
| `--surface-popover`, `--popover-shadow` | Anything that floats: menus, popovers, dropdowns |
| `--danger`, `--warning`, `--success` | Errors and deleting, things to look at, things that went well |

- For a surface with no token, derive it from one: `oklch(from var(--bg) calc(l + 0.018) c h)`. Don't write a fixed gray.
- Use `--warning-text` for amber words and numbers, and `--warning` for dots, icons and rings.
- For a tinted fill, fade a status color: `oklch(from var(--danger) l c h / 0.1)`.
- Separate groups by tone and space before reaching for a line or border.
- Check light, dark and high contrast.

## Text

The typeface is Timeless Sans, in its Grotesk style. Inter covers the characters it lacks. Body text is `--text-md`.

| Token | Size | Use |
|---|---|---|
| `--text-2xs` | 11px | Letters inside small tiles, tiny key hints |
| `--text-xs` | 12px | Badges, counts, captions |
| `--text-sm` | 13px | Hints, secondary lines, shortcut keys |
| `--text-md` | 14px | Body, rows, buttons, fields |
| `--text-lg` | 16px | Popover and dialog titles, large inputs |
| `--text-xl` | 22px | Page titles |

`--text` is a color; `--text-sm` and the rest are sizes.

Show hierarchy with weight and color before size: 500 for labels and controls, 600 for headings, 420 (the font's Regular) for quieter text. Use `font-variant-numeric: tabular-nums` for numbers that change.

## Corners

| Token | Radius | Use |
|---|---|---|
| `--radius-xs` | 4px | Tiny tiles and marks |
| `--radius-sm` | 6px | Menu items, segments, shortcut keys |
| `--radius-md` | 8px | Fields, selects, tooltips, sidebar rows |
| `--radius-lg` | 10px | Menus, dropdowns, groups of rows |
| `--radius-xl` | 14px | Large popovers and floating cards |
| `--radius-full` | 999px | Buttons, badges, switches, tracks |

- A shape nested close inside another takes the outer radius minus the gap. A menu is 10px with 4px padding, so its items are 6px.
- Surfaces of the same kind on one page share a radius.
- Use `50%` for circles and `inherit` for a layer that fills its parent.

## Motion

| Token | Value | Use |
|---|---|---|
| `--duration-fast` | 120ms | Hover and press. The default |
| `--duration-slow` | 250ms | Gentler hovers, such as Settings choices and filled buttons |
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | Things that enter or move |

- Hover and press color changes: `var(--duration-fast) ease`. The gentler ones pair `--duration-slow` with `--ease-out`.
- Things that enter or move: 150–250ms on `--ease-out`. Exits are quicker. These durations have no tokens; pick what suits the distance.
- JavaScript animations can't read the tokens, so they repeat the same numbers.
- Animate `transform` and `opacity`. Grow popovers from their trigger, starting near 0.96 scale rather than 0.
- Respect both `prefers-reduced-motion` and Cooper's own setting, `:root[data-reduce-motion]`.

## Icons

Use `icons.tsx`. Many icons have an outline and a solid version; shared CSS switches to solid when a control is pressed or selected, so don't swap them by hand.

## Rules

- Use a token for every text size, corner and status color. If none fits, pick the nearest.
- Look for an existing class before writing a new control. Settings has buttons, switches, segmented controls, steppers, fields and menus (`.settings-btn`, `.settings-toggle`, `.settings-segmented`, `.settings-stepper`, `.settings-menu`).
- Artwork and showcase pieces can use their own values: preview drawings, logos, app icon frames, the What's New card, and one-off display text such as the welcome headline.

## Exceptions

Every screen is on the scale. The raw values that remain are deliberate: artwork and display text (see Rules), joined pill shapes, and very small details such as hairlines. The red Windows close button follows Windows. The main process can't read these tokens, so corners it sets itself, such as `PIP_RADIUS` for the floating video, repeat the number in `src/main/index.ts`. Change both places together.
