const SLD = new Set(['co', 'com', 'org', 'net', 'gov', 'edu', 'ac']);
const COLORS = ['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange'];
export const GROUP_COLORS = COLORS;

export const tabUrl = (t) => t.url || t.pendingUrl || '';

export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

const isIp = (h) => /^[\d.]+$/.test(h) || h.includes(':');
const sldLen = (parts) => (parts.length >= 3 && parts.at(-1).length === 2 && SLD.has(parts.at(-2)) ? 3 : 2);

export function siteOf(url) {
  const h = hostOf(url);
  if (!h) return null;
  const p = h.split('.');
  if (isIp(h) || p.length <= 2) return h;
  return p.slice(-sldLen(p)).join('.');
}

export function siteLabel(site) {
  const p = site.split('.');
  if (isIp(site) || p.length < 2) return site;
  return p[p.length - sldLen(p)];
}

export function colorFor(name) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

// keyFn(tab) -> {key, title, color?} | null
export function siteKey(level = 'domain') {
  return (t) => {
    const u = tabUrl(t);
    if (level === 'host') {
      const h = hostOf(u);
      return h && { key: h, title: h };
    }
    const s = siteOf(u);
    return s && { key: s, title: siteLabel(s) };
  };
}

const toRegex = (p) => {
  const m = /^\/(.+)\/([a-z]*)$/.exec(p);
  return m ? new RegExp(m[1], m[2] || 'i') : null;
};

// rules: { "Name": ["substr" | "/regex/", ...] | { match: [...], color } }
export function topicKey(rules) {
  const compiled = Object.entries(rules).map(([name, v]) => {
    const list = Array.isArray(v) ? v : v.match ?? [];
    const color = Array.isArray(v) ? undefined : v.color;
    const tests = list.map((p) => toRegex(p) ?? { test: (s) => s.toLowerCase().includes(String(p).toLowerCase()) });
    return { name, color, tests };
  });
  return (t) => {
    const hay = `${t.title ?? ''} ${tabUrl(t)}`;
    const hit = compiled.find((r) => r.tests.some((x) => x.test(hay)));
    return hit && { key: hit.name, title: hit.name, color: hit.color };
  };
}

// Returns [{windowId, title, color, groupId?, tabIds}] — one action per window and bucket.
export function planGroupBy(tabs, groups, keyFn, { min = 2, regroup = false } = {}) {
  const actions = [];
  const windows = [...new Set(tabs.map((t) => t.windowId))];
  for (const windowId of windows) {
    const buckets = new Map();
    for (const t of tabs) {
      if (t.windowId !== windowId || t.pinned) continue;
      if (!regroup && t.groupId > -1) continue;
      const k = keyFn(t);
      if (!k) continue;
      if (!buckets.has(k.key)) buckets.set(k.key, { ...k, tabs: [] });
      buckets.get(k.key).tabs.push(t);
    }
    for (const b of buckets.values()) {
      const existing = groups.find((g) => g.windowId === windowId && g.title === b.title);
      const tabsToAdd = b.tabs.filter((t) => t.groupId !== existing?.id);
      if (!tabsToAdd.length) continue;
      if (!existing && b.tabs.length < min) continue;
      actions.push({
        windowId,
        title: b.title,
        color: existing?.color ?? b.color ?? colorFor(b.title),
        groupId: existing?.id,
        tabIds: tabsToAdd.map((t) => t.id),
      });
    }
  }
  return actions;
}

const sortKeys = {
  domain: (t) => { const s = siteOf(tabUrl(t)); return `${s ? 1 : 2}${s ?? ''}\u0000${t.title ?? ''}`; },
  title: (t) => t.title ?? '',
  url: (t) => tabUrl(t),
};

export function sortTabs(tabs, by) {
  const out = [...tabs];
  if (by === 'accessed') return out.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
  const k = sortKeys[by];
  if (!k) throw new Error(`unknown sort key "${by}" (use domain, title, url, accessed)`);
  return out.sort((a, b) => k(a).localeCompare(k(b)));
}

// Desired layout for one window: pinned stay put, then groups (by title), then ungrouped tabs.
export function planSort(windowTabs, groups, by) {
  const tabs = [...windowTabs].sort((a, b) => a.index - b.index);
  const pinned = tabs.filter((t) => t.pinned);
  const rest = tabs.filter((t) => !t.pinned);
  const groupIds = [...new Set(rest.filter((t) => t.groupId > -1).map((t) => t.groupId))];
  const title = (id) => groups.find((g) => g.id === id)?.title ?? '';
  groupIds.sort((a, b) => title(a).localeCompare(title(b)) || a - b);
  return {
    pinnedCount: pinned.length,
    groups: groupIds.map((id) => ({ id, tabIds: sortTabs(rest.filter((t) => t.groupId === id), by).map((t) => t.id) })),
    ungrouped: sortTabs(rest.filter((t) => t.groupId === -1), by).map((t) => t.id),
  };
}

export function findDuplicates(tabs) {
  const seen = new Map();
  for (const t of [...tabs].sort((a, b) => a.windowId - b.windowId || a.index - b.index)) {
    const u = tabUrl(t).split('#')[0];
    if (!/^https?:/.test(u)) continue;
    if (!seen.has(u)) seen.set(u, []);
    seen.get(u).push(t);
  }
  const rank = (t) => (t.active ? -3 : 0) + (t.pinned ? -2 : 0) + (t.groupId > -1 ? -1 : 0);
  const dupes = [];
  for (const list of seen.values()) {
    if (list.length < 2) continue;
    const keep = [...list].sort((a, b) => rank(a) - rank(b))[0];
    dupes.push(...list.filter((t) => t !== keep).map((t) => ({ tab: t, keep })));
  }
  return dupes;
}
