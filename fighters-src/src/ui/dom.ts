type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

/** Minimal element builder: h('button.cta', { onclick }, 'Fight') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K | `${K}.${string}` | `${K}#${string}`, attrs: Attrs = {}, ...children: Array<Node | string | null | undefined | false>): HTMLElementTagNameMap[K] {
  const [base, ...cls] = tag.split('.');
  const [name, id] = base.split('#');
  const el = document.createElement(name as K);
  if (id) el.id = id;
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className += ' ' + String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else if (k === 'html') el.innerHTML = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export type MenuAction = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

/**
 * Spatial focus navigation for keyboard / gamepad: moves focus to the nearest
 * [data-nav] element in the pressed direction inside `root`.
 */
export function navigate(root: HTMLElement, action: MenuAction): boolean {
  const items = Array.from(root.querySelectorAll<HTMLElement>('[data-nav]:not([disabled])')).filter((e) => e.offsetParent !== null);
  if (!items.length) return false;
  const cur = document.activeElement as HTMLElement | null;
  if (!cur || !items.includes(cur)) {
    items[0].focus();
    return true;
  }
  if (action === 'confirm') {
    cur.click();
    return true;
  }
  if (action === 'back') return false;
  if (cur.tagName === 'INPUT' && (cur as HTMLInputElement).type === 'range' && (action === 'left' || action === 'right')) {
    const r = cur as HTMLInputElement;
    r.value = String(Number(r.value) + (action === 'right' ? 1 : -1) * Number(r.step || 1));
    r.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const it of items) {
    if (it === cur) continue;
    const b = it.getBoundingClientRect();
    const dx = b.left + b.width / 2 - ax;
    const dy = b.top + b.height / 2 - ay;
    const along = action === 'left' ? -dx : action === 'right' ? dx : action === 'up' ? -dy : dy;
    const across = action === 'left' || action === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 2) continue;
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }
  if (best) {
    best.focus();
    return true;
  }
  return false;
}

export interface Screen {
  el: HTMLElement;
  /** returns true when the action was handled */
  onAction?(a: MenuAction): boolean;
  onBack?(): void;
  mounted?(): void;
  dispose?(): void;
}
