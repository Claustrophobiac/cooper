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
    const x = Math.max(1, Math.min(window.innerWidth - 1, Math.round(rect.left + rect.width / 2)));
    const y = Math.max(1, Math.min(window.innerHeight - 1, Math.round(rect.top + rect.height / 2)));
    return {
      x,
      y,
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
