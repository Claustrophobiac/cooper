// Pure isolated-world DOM script builders and URL helpers for agent-owned tabs.
// Every parameter is serialized with JSON.stringify; no agent text is ever evaluated as code.

export const AGENT_WORLD_ID = 999
export const MAX_SNAPSHOT_ELEMENTS = 200
export const MAX_SNAPSHOT_TEXT = 12000

export function isAllowedAgentUrl(raw: string): boolean {
  if (!raw || /[\p{Cc}\p{Cf}]/u.test(raw)) return false
  try {
    const url = new URL(raw)
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
  } catch {
    return false
  }
}

export function sanitizeAgentUrl(raw: string): string {
  if (!raw || raw === 'about:blank') return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    url.username = ''
    url.password = ''
    return url.toString()
  } catch {
    return ''
  }
}

const RESOLVE_HELPER = `
const __store = (globalThis.__cooperAgentRefs ??= { seq: 0, map: new Map() });
function __walkRoots(root, visit, depth = 0) {
  if (!root || depth > 8) return;
  visit(root);
  const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
  for (const el of all) {
    if (el.shadowRoot) __walkRoots(el.shadowRoot, visit, depth + 1);
  }
}
function __queryAllDeep(selector, limit = 1000) {
  const out = [];
  const seen = new Set();
  __walkRoots(document, root => {
    if (out.length >= limit) return;
    let list;
    try { list = root.querySelectorAll(selector); } catch { return; }
    for (const el of list) {
      if (out.length >= limit) break;
      if (seen.has(el)) continue;
      seen.add(el);
      out.push(el);
    }
  });
  return out;
}
function __queryOneDeep(selector) {
  let found = null;
  let invalid = false;
  __walkRoots(document, root => {
    if (found || invalid) return;
    try {
      const hit = root.querySelector(selector);
      if (hit) found = hit;
    } catch {
      invalid = true;
    }
  });
  return invalid ? { error: 'Invalid CSS selector.' } : { el: found };
}
function __isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.closest && el.closest('[aria-hidden="true"]')) return false;
  const style = window.getComputedStyle(el);
  if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function __clean(text, max = 120) {
  const s = String(text ?? '').replace(/\\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function __labelFor(el) {
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return __clean(aria);
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const root = el.getRootNode && el.getRootNode();
    const parts = labelledBy.split(/\\s+/).map(id => (root && root.getElementById ? root.getElementById(id) : null)?.textContent ?? document.getElementById(id)?.textContent ?? '').filter(Boolean);
    if (parts.length) return __clean(parts.join(' '));
  }
  if ('labels' in el && el.labels && el.labels.length) {
    const text = Array.from(el.labels).map(l => l.textContent ?? '').join(' ');
    if (text.trim()) return __clean(text);
  }
  const placeholder = el.getAttribute('placeholder');
  if (placeholder && placeholder.trim()) return __clean(placeholder);
  const title = el.getAttribute('title') || el.getAttribute('alt');
  if (title && title.trim()) return __clean(title);
  if (el.tagName === 'INPUT' && ['button', 'submit', 'reset'].includes((el.getAttribute('type') || '').toLowerCase())) {
    return __clean(el.value);
  }
  return __clean(el.innerText || el.textContent || '');
}
function __roleFor(el) {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.toLowerCase();
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return 'link';
  if (tag === 'button' || tag === 'summary') return 'button';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return 'combobox';
  if (tag === 'input') {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (t === 'checkbox') return 'checkbox';
    if (t === 'radio') return 'radio';
    if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
    if (t === 'search') return 'searchbox';
    return 'textbox';
  }
  if (el.isContentEditable) return 'textbox';
  return tag;
}
function __hitAt(x, y) {
  let hit = document.elementFromPoint(x, y);
  while (hit && hit.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}
function __reaches(hit, el) {
  for (let node = hit; node; node = node.assignedSlot || node.parentNode || node.host) {
    if (node === el) return true;
    // Styled checkboxes and radios are often covered by their own label.
    if (node.tagName === 'LABEL' && node.control === el) return true;
  }
  return false;
}
function __resolveTarget(ref, selector) {
  if (ref) {
    const el = __store.map.get(ref);
    if (!el || !el.isConnected) return { error: 'Element ref not found or stale. Run browser.snapshot again.' };
    return { el };
  }
  if (selector) {
    const res = __queryOneDeep(selector);
    if (res.error) return res;
    if (!res.el) return { error: 'No element matched selector.' };
    return { el: res.el };
  }
  return { error: 'Missing target ref or selector.' };
}
`

export function buildSnapshotScript(readOnly = false): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const readOnly = ${JSON.stringify(readOnly)};
    if (!readOnly) {
      __store.seq = 0;
      __store.map.clear();
    }
    const query = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'textarea',
      'select',
      'summary',
      '[contenteditable="true"]',
      '[contenteditable=""]',
      '[role="button"]',
      '[role="link"]',
      '[role="textbox"]',
      '[role="searchbox"]',
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="combobox"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="switch"]',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',');
    const elements = [];
    let seq = 0;
    for (const el of __queryAllDeep(query, ${MAX_SNAPSHOT_ELEMENTS} * 3)) {
      if (elements.length >= ${MAX_SNAPSHOT_ELEMENTS}) break;
      if (!__isVisible(el)) continue;
      const tag = el.tagName.toLowerCase();
      const role = __roleFor(el);
      const name = __labelFor(el);
      const entry = { role };
      if (!readOnly) {
        const ref = 'e' + (++__store.seq);
        __store.map.set(ref, el);
        entry.ref = ref;
      } else {
        seq++;
      }
      if (tag !== role) entry.tag = tag;
      if (name) entry.name = name;
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        entry.type = type;
        if (type === 'password') {
          if (el.value) entry.value = '[redacted]';
        } else if (type === 'checkbox' || type === 'radio') {
          entry.checked = Boolean(el.checked);
        } else if (el.value) {
          entry.value = __clean(el.value, 200);
        }
      } else if (tag === 'textarea' || tag === 'select') {
        if (el.value) entry.value = __clean(el.value, 200);
      } else if (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-checked') === 'false') {
        entry.checked = el.getAttribute('aria-checked') === 'true';
      }
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') entry.disabled = true;
      if (tag === 'a' && el.href) {
        try {
          const u = new URL(el.href);
          if (u.protocol === 'http:' || u.protocol === 'https:') {
            u.username = '';
            u.password = '';
            entry.href = u.toString().slice(0, 500);
          }
        } catch {}
      }
      elements.push(entry);
    }
    const rawText = String(document.body?.innerText ?? '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
    const truncated = rawText.length > ${MAX_SNAPSHOT_TEXT};
    const text = truncated ? rawText.slice(0, ${MAX_SNAPSHOT_TEXT}) : rawText;
    return {
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
        scrollHeight: Math.round(document.documentElement?.scrollHeight ?? 0)
      },
      elements,
      text,
      truncated
    };
  })()`
}

export function buildPreparePointerScript(ref?: string, selector?: string, allowDisabled = false): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const found = __resolveTarget(${JSON.stringify(ref ?? null)}, ${JSON.stringify(selector ?? null)});
    if (found.error) return found;
    const el = found.el;
    if (!${JSON.stringify(allowDisabled)} && (el.disabled || el.getAttribute('aria-disabled') === 'true')) {
      return { error: 'Target element is disabled.' };
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return { error: 'Target element is not visible.' };
    }
    // Aim only where the pointer would really reach the target. Wrapped links can miss at
    // their centre, and banners or dialogs can sit on top.
    const boxes = [rect, ...Array.from(el.getClientRects()).slice(0, 8)].filter(r => r.width > 0 && r.height > 0);
    let point = null;
    let cover = null;
    for (const r of boxes) {
      for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) {
        const px = Math.max(1, Math.min(window.innerWidth - 1, Math.round(r.left + r.width * fx)));
        const py = Math.max(1, Math.min(window.innerHeight - 1, Math.round(r.top + r.height * fy)));
        const hit = __hitAt(px, py);
        if (__reaches(hit, el)) { point = { x: px, y: py }; break; }
        cover = cover || hit;
      }
      if (point) break;
    }
    if (!point) {
      const what = cover ? '<' + cover.tagName.toLowerCase() + '>' + (__labelFor(cover) ? ' “' + __clean(__labelFor(cover), 60) + '”' : '') : 'something else';
      return { error: 'Target is covered by ' + what + '. Close it or scroll, then try again.' };
    }
    return {
      x: point.x,
      y: point.y,
      tag: el.tagName.toLowerCase(),
      role: __roleFor(el),
      name: __labelFor(el)
    };
  })()`
}

export function buildPrepareClickScript(ref?: string, selector?: string): string {
  return buildPreparePointerScript(ref, selector, false)
}

export function buildFillScript(value: string, ref?: string, selector?: string): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const found = __resolveTarget(${JSON.stringify(ref ?? null)}, ${JSON.stringify(selector ?? null)});
    if (found.error) return found;
    const el = found.el;
    const tag = el.tagName.toLowerCase();
    const value = ${JSON.stringify(value)};
    if (tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'file') {
      return { error: 'File inputs cannot be filled by agents.' };
    }
    if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') {
      return { error: 'Target element is disabled or read-only.' };
    }
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    if (typeof el.focus === 'function') el.focus();
    if (tag === 'select') {
      const options = Array.from(el.options || []);
      const match = options.find(opt => opt.value === value || opt.text.trim() === value);
      if (!match) return { error: 'No select option matched the supplied value.' };
      el.value = match.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (tag === 'input' || tag === 'textarea') {
      const proto = tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(el, value);
      else el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el.isContentEditable) {
      el.textContent = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      return { error: 'Target element is not editable.' };
    }
    return {
      tag,
      role: __roleFor(el),
      name: __labelFor(el)
    };
  })()`
}

export function buildScrollScript(direction?: 'up' | 'down' | 'top' | 'bottom', amount = 500, ref?: string): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const ref = ${JSON.stringify(ref ?? null)};
    const direction = ${JSON.stringify(direction ?? null)};
    const amount = ${JSON.stringify(amount)};
    if (ref) {
      const found = __resolveTarget(ref, null);
      if (found.error) return found;
      found.el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    } else if (direction === 'top') {
      window.scrollTo({ top: 0, behavior: 'instant' });
    } else if (direction === 'bottom') {
      window.scrollTo({ top: document.documentElement?.scrollHeight ?? 0, behavior: 'instant' });
    } else if (direction === 'down') {
      window.scrollBy({ top: amount, behavior: 'instant' });
    } else if (direction === 'up') {
      window.scrollBy({ top: -amount, behavior: 'instant' });
    }
    return {
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      scrollHeight: Math.round(document.documentElement?.scrollHeight ?? 0),
      viewportHeight: window.innerHeight
    };
  })()`
}

export function buildWaitProbeScript(selector?: string, text?: string): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const selector = ${JSON.stringify(selector ?? null)};
    const text = ${JSON.stringify(text ?? null)};
    if (selector) {
      const res = __queryOneDeep(selector);
      if (res.error) return res;
      return { matched: Boolean(res.el && __isVisible(res.el)) };
    }
    if (text) {
      if (String(document.body?.innerText ?? '').includes(text)) return { matched: true };
      let matched = false;
      __walkRoots(document, root => {
        if (matched || root === document) return;
        if (String(root.textContent ?? '').includes(text)) matched = true;
      });
      return { matched };
    }
    return { matched: true };
  })()`
}

export function buildQueryScript(
  selector: string,
  opts: { styles?: string[]; attributes?: string[]; includeText?: boolean; limit?: number } = {}
): string {
  const styles = opts.styles ?? []
  const attributes = opts.attributes ?? []
  const includeText = Boolean(opts.includeText)
  const limit = Math.max(1, Math.min(50, opts.limit ?? 20))
  return `(() => {
    ${RESOLVE_HELPER}
    const selector = ${JSON.stringify(selector)};
    const styleProps = ${JSON.stringify(styles)};
    const attrNames = ${JSON.stringify(attributes)};
    const includeText = ${JSON.stringify(includeText)};
    const limit = ${JSON.stringify(limit)};
    try { document.querySelector(selector); } catch { return { error: 'Invalid CSS selector.' }; }
    const all = __queryAllDeep(selector, 1000);
    const elements = [];
    for (const el of all) {
      if (elements.length >= limit) break;
      const tag = el.tagName.toLowerCase();
      const role = __roleFor(el);
      const name = __labelFor(el);
      const r = el.getBoundingClientRect();
      const entry = {
        tag,
        role,
        visible: __isVisible(el),
        rect: {
          x: Math.round(r.left),
          y: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height)
        }
      };
      if (name) entry.name = name;
      const isPassword = tag === 'input' && (el.getAttribute('type') || '').toLowerCase() === 'password';
      if (includeText && !isPassword) {
        entry.text = __clean(el.innerText || el.textContent || '', 500);
      }
      if (attrNames.length) {
        const attrs = {};
        for (const attr of attrNames) {
          const lower = attr.toLowerCase();
          if (isPassword && lower === 'value') {
            attrs[attr] = el.value ? '[redacted]' : null;
            continue;
          }
          let val = el.getAttribute(attr);
          if (val !== null && (lower === 'href' || lower === 'src')) {
            try {
              const u = new URL(val, location.href);
              if (u.protocol === 'http:' || u.protocol === 'https:') {
                u.username = '';
                u.password = '';
                val = u.toString().slice(0, 500);
              }
            } catch {}
          }
          attrs[attr] = val !== null ? String(val).slice(0, 500) : null;
        }
        entry.attributes = attrs;
      }
      if (styleProps.length) {
        const cs = window.getComputedStyle(el);
        const styles = {};
        for (const prop of styleProps) {
          styles[prop] = cs ? cs.getPropertyValue(prop).trim() : '';
        }
        entry.styles = styles;
      }
      elements.push(entry);
    }
    return { total: all.length, elements };
  })()`
}

export function buildMeasureTargetScript(ref?: string, selector?: string): string {
  return `(() => {
    ${RESOLVE_HELPER}
    const found = __resolveTarget(${JSON.stringify(ref ?? null)}, ${JSON.stringify(selector ?? null)});
    if (found.error) return found;
    const el = found.el;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.floor(r.left));
    const y = Math.max(0, Math.floor(r.top));
    const right = Math.min(window.innerWidth, Math.ceil(r.right));
    const bottom = Math.min(window.innerHeight, Math.ceil(r.bottom));
    const width = right - x;
    const height = bottom - y;
    if (width <= 0 || height <= 0) return { error: 'Target element is outside the visible viewport.' };
    return { x, y, width, height };
  })()`
}

export function buildAnnotateOverlayScript(show: boolean): string {
  if (!show) {
    return `(() => {
      const existing = document.getElementById('__cooperAgentOverlay');
      if (existing) existing.remove();
      return { removed: true };
    })()`
  }
  return `(() => {
    ${RESOLVE_HELPER}
    const existing = document.getElementById('__cooperAgentOverlay');
    if (existing) existing.remove();
    if (__store.map.size === 0) {
      const query = 'a[href],button,input:not([type="hidden"]),textarea,select,summary,[role="button"],[role="link"],[role="textbox"],[role="tab"],[tabindex]:not([tabindex="-1"])';
      for (const el of __queryAllDeep(query, ${MAX_SNAPSHOT_ELEMENTS} * 2)) {
        if (__store.map.size >= ${MAX_SNAPSHOT_ELEMENTS}) break;
        if (!__isVisible(el)) continue;
        __store.map.set('e' + (++__store.seq), el);
      }
    }
    const root = document.createElement('div');
    root.id = '__cooperAgentOverlay';
    root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';
    let count = 0;
    for (const [ref, el] of __store.map.entries()) {
      if (!el || !el.isConnected || !__isVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) continue;
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;box-sizing:border-box;border:1.5px solid #2563eb;background:rgba(37,99,235,0.06);border-radius:3px;' +
        'left:' + Math.max(0, r.left) + 'px;top:' + Math.max(0, r.top) + 'px;' +
        'width:' + Math.max(2, Math.min(window.innerWidth - Math.max(0, r.left), r.width)) + 'px;' +
        'height:' + Math.max(2, Math.min(window.innerHeight - Math.max(0, r.top), r.height)) + 'px;';
      const badge = document.createElement('span');
      badge.textContent = ref;
      badge.style.cssText = 'position:fixed;font:600 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:#fff;background:#1d4ed8;padding:2px 4px;border-radius:3px;box-shadow:0 1px 2px rgba(0,0,0,0.35);' +
        'left:' + Math.max(0, Math.min(window.innerWidth - 32, r.left)) + 'px;' +
        'top:' + Math.max(0, r.top - 15) + 'px;';
      root.appendChild(box);
      root.appendChild(badge);
      count++;
    }
    (document.documentElement || document.body).appendChild(root);
    return { count };
  })()`
}
