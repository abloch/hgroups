import { tabUrl } from './plan.js';

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function formatTab(t, width = process.stdout.columns || 120) {
  const flags = `${t.active ? '*' : ' '}${t.pinned ? 'p' : ' '}`;
  const head = `${String(t.id).padStart(6)} ${flags} `;
  const room = Math.max(40, width - head.length);
  const title = clip(t.title || '(untitled)', Math.floor(room * 0.5));
  return `${head}${title}  ${clip(tabUrl(t), room - title.length - 2)}`;
}

export function formatTabs(tabs, groups) {
  const lines = [];
  const wins = [...new Set(tabs.map((t) => t.windowId))];
  for (const w of wins) {
    const wt = tabs.filter((t) => t.windowId === w).sort((a, b) => a.index - b.index);
    lines.push(`Window ${w} (${wt.length} tabs)`);
    let cur = -2;
    for (const t of wt) {
      if (t.groupId !== cur) {
        cur = t.groupId;
        if (cur > -1) {
          const g = groups.find((x) => x.id === cur);
          const n = wt.filter((x) => x.groupId === cur).length;
          lines.push(`  [${g?.title || '(unnamed)'}] group ${cur}, ${g?.color ?? '?'}${g?.collapsed ? ', collapsed' : ''}, ${n} tabs`);
        }
      }
      lines.push((t.groupId > -1 ? '    ' : '  ') + formatTab(t));
    }
  }
  return lines.join('\n');
}

export function formatGroups(groups, tabs) {
  return groups
    .map((g) => `${String(g.id).padStart(10)}  w${g.windowId}  ${(g.color ?? '').padEnd(7)} ${String(tabs.filter((t) => t.groupId === g.id).length).padStart(3)} tabs  ${g.title || '(unnamed)'}${g.collapsed ? '  [collapsed]' : ''}`)
    .join('\n');
}
