// In-memory stand-in for the Chrome extension: polls the daemon and executes the same API calls.
import http from 'node:http';

export function createBrowser(seed) {
  let nextTab = 100;
  let nextGroup = 1;
  const windows = seed.windows.map((w) => ({ id: w.id, focused: !!w.focused, tabs: [] }));
  const groups = new Map();
  const mk = (win, t) => ({ id: t.id ?? nextTab++, windowId: win.id, groupId: -1, pinned: false, active: false, title: t.title ?? t.url, url: t.url, lastAccessed: 0, ...t });
  seed.windows.forEach((w, i) => windows[i].tabs.push(...w.tabs.map((t) => mk(windows[i], t))));
  const win = (id) => windows.find((w) => w.id === id);
  const all = () => windows.flatMap((w) => w.tabs);
  const find = (id) => all().find((t) => t.id === id) ?? Object.assign(new Error(`No tab with id: ${id}.`), { throwIt: true });
  const view = (w) => w.tabs.map((t, index) => ({ ...t, index }));
  const detach = (t) => { const w = win(t.windowId); w.tabs.splice(w.tabs.indexOf(t), 1); };
  const gc = () => { for (const id of [...groups.keys()]) if (!all().some((t) => t.groupId === id)) groups.delete(id); };
  const insert = (t, w, index) => { t.windowId = w.id; w.tabs.splice(index < 0 || index > w.tabs.length ? w.tabs.length : index, 0, t); };
  const fixGroup = (t) => {
    const w = win(t.windowId), i = w.tabs.indexOf(t);
    const l = w.tabs[i - 1]?.groupId ?? -1, r = w.tabs[i + 1]?.groupId ?? -1;
    if (l > -1 && l === r) t.groupId = l;
    else if (t.groupId > -1 && t.groupId !== l && t.groupId !== r) t.groupId = -1;
  };
  const need = (v) => { if (v instanceof Error) throw v; return v; };

  const api = {
    'windows.getAll': () => windows.map((w) => ({ id: w.id, focused: w.focused })),
    'windows.update': (id, p) => { windows.forEach((w) => (w.focused = w.id === id && !!p.focused)); },
    'tabs.query': (q = {}) => windows.flatMap(view).filter((t) => (q.windowId == null || t.windowId === q.windowId)),
    'tabs.get': (id) => view(win(need(find(id)).windowId)).find((t) => t.id === id),
    'tabs.create': (p = {}) => {
      const w = win(p.windowId ?? windows.find((x) => x.focused)?.id ?? windows[0].id);
      const t = mk(w, { url: p.url ?? 'chrome://newtab/', title: p.url ? p.url : 'New Tab' });
      const n = w.tabs.filter((x) => x.pinned).length;
      insert(t, w, p.index != null ? Math.max(p.index, n) : -1);
      if (p.active) { w.tabs.forEach((x) => (x.active = false)); t.active = true; }
      return view(w).find((x) => x.id === t.id);
    },
    'tabs.update': (id, p) => {
      const t = need(find(id));
      if ('active' in p) { win(t.windowId).tabs.forEach((x) => (x.active = false)); t.active = !!p.active; }
      if ('pinned' in p && p.pinned !== t.pinned) {
        const w = win(t.windowId); detach(t); t.pinned = p.pinned;
        const n = w.tabs.filter((x) => x.pinned).length;
        insert(t, w, p.pinned ? n : n); t.groupId = -1;
      }
    },
    'tabs.move': (ids, p) => {
      const list = [].concat(ids);
      let idx = p.index;
      for (const id of list) {
        const t = need(find(id)); const w = p.windowId != null ? win(p.windowId) : win(t.windowId);
        detach(t); insert(t, w, idx); fixGroup(t);
        if (idx >= 0) idx++;
      }
      gc();
    },
    'tabs.group': (o) => {
      const ts = [].concat(o.tabIds).map((i) => need(find(i)));
      let gid = o.groupId, w;
      if (gid != null) { w = win(all().find((t) => t.groupId === gid).windowId); }
      else { gid = nextGroup++; w = win(o.createProperties?.windowId ?? ts[0].windowId); groups.set(gid, { id: gid, windowId: w.id, title: '', color: 'grey', collapsed: false }); }
      for (const t of ts) {
        detach(t);
        const last = w.tabs.reduce((m, x, i) => (x.groupId === gid ? i : m), -1);
        insert(t, w, last >= 0 ? last + 1 : w.tabs.length); t.groupId = gid;
      }
      gc();
      return gid;
    },
    'tabs.ungroup': (ids) => {
      for (const id of [].concat(ids)) {
        const t = need(find(id)); const g = t.groupId; const w = win(t.windowId);
        detach(t); t.groupId = -1;
        const last = w.tabs.reduce((m, x, i) => (x.groupId === g ? i : m), -1);
        insert(t, w, g > -1 && last >= 0 ? last + 1 : w.tabs.length);
      }
      gc();
    },
    'tabs.remove': (ids) => { for (const id of [].concat(ids)) detach(need(find(id))); gc(); },
    'tabGroups.query': () => [...groups.values()],
    'tabGroups.get': (id) => groups.get(id),
    'tabGroups.update': (id, p) => Object.assign(groups.get(id), p),
    'tabGroups.move': (id, p) => {
      const g = groups.get(id); const w0 = win(g.windowId); const w = p.windowId != null ? win(p.windowId) : w0;
      const ts = w0.tabs.filter((t) => t.groupId === id);
      ts.forEach(detach); g.windowId = w.id;
      const at = p.index < 0 || p.index > w.tabs.length ? w.tabs.length : p.index;
      ts.forEach((t, i) => insert(t, w, at + i));
    },
  };

  return {
    api,
    order: (windowId) => win(windowId).tabs.map((t) => t.id),
    titles: (windowId) => win(windowId).tabs.map((t) => t.title),
    groupOf: (id) => find(id).groupId,
    groups: () => [...groups.values()],
    has: (id) => all().some((t) => t.id === id),
    tabCount: () => all().length,
  };
}

export function connect(port, browser) {
  let stopped = false;
  const req = (path, body) =>
    new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { origin: 'chrome-extension://testid' } }, (res) => {
        let s = '';
        res.on('data', (d) => (s += d));
        res.on('end', () => resolve({ status: res.statusCode, body: s }));
      });
      r.on('error', reject);
      r.end(body ? JSON.stringify(body) : undefined);
    });
  (async () => {
    while (!stopped) {
      try {
        const r = await req('/poll');
        if (r.status === 200) {
          for (const c of JSON.parse(r.body)) {
            let out;
            try { out = { id: c.id, ok: true, value: (await browser.api[c.api](...c.args)) ?? null }; } catch (e) { out = { id: c.id, ok: false, error: e.message }; }
            await req('/result', out);
          }
        }
      } catch { await new Promise((r) => setTimeout(r, 50)); }
    }
  })();
  return { stop: () => { stopped = true; } };
}
