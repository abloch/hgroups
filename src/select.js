import { hostOf, siteOf, tabUrl } from './plan.js';

export function resolveGroup(groups, ref, windowId) {
  const pool = windowId == null ? groups : groups.filter((g) => g.windowId === windowId);
  if (/^\d+$/.test(ref) && pool.some((g) => g.id === Number(ref))) return pool.find((g) => g.id === Number(ref));
  const q = ref.toLowerCase();
  let hits = pool.filter((g) => (g.title ?? '').toLowerCase() === q);
  if (!hits.length) hits = pool.filter((g) => (g.title ?? '').toLowerCase().includes(q));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`no group matches "${ref}"`);
  throw new Error(`"${ref}" is ambiguous: ${hits.map((g) => `${g.id}:${g.title}`).join(', ')} (use the id)`);
}

function matcher(q) {
  const m = /^\/(.+)\/([a-z]*)$/.exec(q);
  if (m) {
    const re = new RegExp(m[1], m[2] || 'i');
    return (s) => re.test(s);
  }
  const lq = q.toLowerCase();
  return (s) => s.toLowerCase().includes(lq);
}

export function hasSelector(o, ids) {
  return Boolean(ids.length || o.match || o.domain || o.group || o.window || o.all);
}

export function selectTabs({ tabs, groups, windows }, o, ids = []) {
  let out = tabs;
  if (ids.length) {
    const want = new Set(ids.map(Number));
    const missing = [...want].filter((i) => !tabs.some((t) => t.id === i));
    if (missing.length) throw new Error(`no such tab id: ${missing.join(', ')}`);
    out = out.filter((t) => want.has(t.id));
  }
  if (o.window) {
    const w = o.window === 'current' ? windows.find((x) => x.focused)?.id ?? windows[0]?.id : Number(o.window);
    out = out.filter((t) => t.windowId === w);
  }
  if (o.group) {
    if (o.group === 'none') out = out.filter((t) => t.groupId === -1);
    else {
      const g = resolveGroup(groups, o.group, o.window ? out[0]?.windowId : undefined);
      out = out.filter((t) => t.groupId === g.id);
    }
  }
  if (o.domain) {
    const d = o.domain.toLowerCase().replace(/^www\./, '');
    out = out.filter((t) => {
      const h = hostOf(tabUrl(t));
      return h && (h === d || h.endsWith('.' + d) || siteOf(tabUrl(t)) === d);
    });
  }
  if (o.match) {
    const test = matcher(o.match);
    out = out.filter((t) => test(`${t.title ?? ''} ${tabUrl(t)}`));
  }
  return out;
}
