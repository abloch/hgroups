import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chrome, daemonStatus, stopDaemon } from './rpc.js';
import { startDaemon } from './daemon.js';
import { confirm } from './confirm.js';
import { formatTab, formatTabs, formatGroups } from './format.js';
import { selectTabs, hasSelector, resolveGroup } from './select.js';
import { GROUP_COLORS, colorFor, findDuplicates, planGroupBy, planSort, siteKey, topicKey } from './plan.js';

const OPTIONS = {
  yes: { type: 'boolean', short: 'y' },
  'dry-run': { type: 'boolean', short: 'n' },
  json: { type: 'boolean' },
  all: { type: 'boolean', short: 'a' },
  regroup: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  window: { type: 'string', short: 'w' },
  group: { type: 'string', short: 'g' },
  match: { type: 'string', short: 'm' },
  domain: { type: 'string', short: 'd' },
  by: { type: 'string' },
  color: { type: 'string', short: 'c' },
  min: { type: 'string' },
  level: { type: 'string' },
  rules: { type: 'string' },
  index: { type: 'string' },
  'to-group': { type: 'string' },
};

export const HELP = `hgroups — manage Chrome tabs and groups from the terminal

Setup
  hgroups extension                 show the extension folder and how to load it
  hgroups status                    check daemon and Chrome connection
  hgroups completions <bash|zsh>    print the shell completion script
  hgroups mcp                       run as an MCP server on stdin/stdout (for AI assistants)
  hgroups daemon [stop]             run the bridge daemon in the foreground (normally auto-started)

Tabs
  hgroups tabs [list]  [selectors]  list tabs (--json for machine output)
  hgroups tabs search <text>        same as: tabs --match <text>
  hgroups tabs new [url…] [--window W] [--index N] [--group G]   open new tab(s), optionally into a group
  hgroups tabs focus <id>
  hgroups tabs move   <selectors> [--window W] [--index N] [--to-group G|none]   (none = take out of its group)
  hgroups tabs pin|unpin|ungroup <selectors>
  hgroups tabs close  <selectors>   asks to confirm (--yes to skip)
  hgroups tabs dedupe               close duplicate URLs, keeps one per URL (asks)

Groups
  hgroups groups                    list groups
  hgroups group new <name> [url…] [--window W] [--color C]   new group with new tab(s)
  hgroups group create <name> <selectors> [--color C]          group existing tabs
  hgroups group add <group> <selectors>
  hgroups group rename <group> <new name>
  hgroups group color <group> <color>
  hgroups group collapse|expand <group> | --all
  hgroups group ungroup <group>
  hgroups group move <group> [--window W] [--index N]
  hgroups group close <group>       closes the group's tabs (asks)

Organize
  hgroups organize site  [--level domain|host] [--min 2] [--regroup] [--window W]
  hgroups organize topic [--rules topics.json] [--min 1] [--regroup] [--window W]
  hgroups sort [--by domain|title|url|accessed] [--window W]
  (all of these accept --dry-run / -n)

Selectors (combine; they are ANDed): tab ids, --match TEXT|/regex/, --domain D,
  --group NAME|ID|none, --window ID|current, --all
Groups can be given by id or by (partial) title. Colors: ${GROUP_COLORS.join(', ')}.
Topic rules (~/.config/helium-groups/topics.json): {"Work": ["github.com", "/jira/"], "News": {"match": ["bbc"], "color": "red"}}
`;

const load = async () => {
  const [tabs, groups, windows] = await Promise.all([
    chrome('tabs.query', {}),
    chrome('tabGroups.query', {}),
    chrome('windows.getAll', {}),
  ]);
  return { tabs, groups, windows };
};

const need = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

function pick(state, o, ids, { allowNone = false } = {}) {
  if (!allowNone) need(hasSelector(o, ids), 'no tabs selected: give tab ids, --match, --domain, --group, --window or --all');
  const tabs = selectTabs(state, o, ids);
  need(tabs.length || allowNone, 'no tabs match');
  return tabs;
}

const toUrl = (u) => (/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`);

async function newTabs(urls, o, state) {
  const list = urls.length ? urls.map(toUrl) : [undefined];
  let windowId;
  if (o.window && o.window !== 'current') windowId = Number(o.window);
  else if (o.window) windowId = state.windows.find((w) => w.focused)?.id ?? state.windows[0]?.id;
  const created = [];
  for (const url of list) {
    const props = { active: false };
    if (url) props.url = url;
    if (windowId != null) props.windowId = windowId;
    if (o.index != null) props.index = Number(o.index) + created.length;
    created.push(await chrome('tabs.create', props));
  }
  return created;
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function applyAction(a) {
  let gid = a.groupId;
  if (gid == null) {
    gid = await chrome('tabs.group', { tabIds: a.tabIds, createProperties: { windowId: a.windowId } });
    await chrome('tabGroups.update', gid, { title: a.title, color: a.color });
  } else await chrome('tabs.group', { tabIds: a.tabIds, groupId: gid });
  return gid;
}

async function closeTabs(tabs, o, log, what = 'tabs') {
  if (!tabs.length) return log('nothing to close');
  log(tabs.slice(0, 25).map((t) => formatTab(t)).join('\n') + (tabs.length > 25 ? `\n   … and ${tabs.length - 25} more` : ''));
  if (o['dry-run']) return log(`dry run: would close ${plural(tabs.length, 'tab')}`);
  if (!(await confirm(`Close ${plural(tabs.length, 'tab')}${what === 'tabs' ? '' : ` (${what})`}?`, { yes: o.yes }))) return log('cancelled, nothing closed');
  await chrome('tabs.remove', tabs.map((t) => t.id));
  log(`closed ${plural(tabs.length, 'tab')}`);
}

function validColor(c) {
  need(GROUP_COLORS.includes(c), `invalid color "${c}" (use ${GROUP_COLORS.join(', ')})`);
  return c;
}

const sub = {
  async tabs(args, o, log) {
    const verb = args[0] && !/^\d+$/.test(args[0]) ? args.shift() : 'list';
    const state = await load();
    const ids = args.filter((a) => /^\d+$/.test(a));
    switch (verb) {
      case 'list': {
        const tabs = selectTabs(state, o, ids);
        return log(o.json ? JSON.stringify(tabs, null, 2) : tabs.length ? formatTabs(tabs, state.groups) : 'no tabs');
      }
      case 'search': {
        need(args.length, 'usage: tabs search <text>');
        const tabs = selectTabs(state, { ...o, match: args.join(' ') });
        return log(o.json ? JSON.stringify(tabs, null, 2) : tabs.length ? formatTabs(tabs, state.groups) : 'no matches');
      }
      case 'focus': {
        const [t] = pick(state, {}, ids.slice(0, 1));
        await chrome('tabs.update', t.id, { active: true });
        await chrome('windows.update', t.windowId, { focused: true });
        return log(`focused tab ${t.id}`);
      }
      case 'new': {
        const created = await newTabs(args, o, state);
        if (o.group) {
          const g = resolveGroup(state.groups, o.group);
          await chrome('tabs.group', { tabIds: created.map((t) => t.id), groupId: g.id });
        }
        return log(`opened ${plural(created.length, 'tab')}: ${created.map((t) => t.id).join(' ')}${o.group ? ` in group "${resolveGroup(state.groups, o.group).title}"` : ''}`);
      }
      case 'rename':
        throw new Error('tabs cannot be renamed: Chrome has no API for it (a tab title comes from its page). Use "group rename" for groups.');
      case 'pin':
      case 'unpin': {
        const tabs = pick(state, o, ids);
        for (const t of tabs) await chrome('tabs.update', t.id, { pinned: verb === 'pin' });
        return log(`${verb}ned ${plural(tabs.length, 'tab')}`);
      }
      case 'ungroup': {
        const tabs = pick(state, o, ids).filter((t) => t.groupId > -1);
        if (tabs.length) await chrome('tabs.ungroup', tabs.map((t) => t.id));
        return log(`ungrouped ${plural(tabs.length, 'tab')}`);
      }
      case 'move': {
        const tabs = pick(state, { ...o, window: undefined }, ids);
        need(o.window || o.index || o['to-group'], 'usage: tabs move <selectors> [--window W] [--index N] [--to-group G]');
        if (o['to-group'] === 'none') {
          const grouped = tabs.filter((t) => t.groupId > -1);
          if (grouped.length) await chrome('tabs.ungroup', grouped.map((t) => t.id));
          return log(`moved ${plural(grouped.length, 'tab')} out of their groups`);
        }
        if (o['to-group']) {
          const g = resolveGroup(state.groups, o['to-group']);
          await chrome('tabs.group', { tabIds: tabs.map((t) => t.id), groupId: g.id });
          return log(`moved ${plural(tabs.length, 'tab')} to group "${g.title}"`);
        }
        const props = { index: o.index != null ? Number(o.index) : -1 };
        if (o.window && o.window !== 'current') props.windowId = Number(o.window);
        await chrome('tabs.move', tabs.map((t) => t.id), props);
        return log(`moved ${plural(tabs.length, 'tab')}`);
      }
      case 'close': {
        return closeTabs(pick(state, o, ids), o, log);
      }
      case 'dedupe': {
        const scope = selectTabs(state, o, ids);
        return closeTabs(findDuplicates(scope).map((d) => d.tab), o, log, 'duplicates');
      }
      default:
        throw new Error(`unknown tabs command "${verb}"`);
    }
  },

  async groups(_a, o, log) {
    const { tabs, groups } = await load();
    log(o.json ? JSON.stringify(groups, null, 2) : groups.length ? formatGroups(groups, tabs) : 'no groups');
  },

  async group(args, o, log) {
    const verb = args.shift();
    need(verb, 'usage: group <new|create|add|rename|color|collapse|expand|ungroup|move|close> …');
    const state = await load();
    const { tabs, groups } = state;
    const ids = (list) => list.filter((a) => /^\d+$/.test(a));
    const members = (g) => tabs.filter((t) => t.groupId === g.id);
    switch (verb) {
      case 'create': {
        const name = args.shift();
        need(name, 'usage: group create <name> <selectors>');
        const sel = pick(state, o, ids(args));
        const color = validColor(o.color ?? colorFor(name));
        for (const windowId of new Set(sel.map((t) => t.windowId))) {
          const gid = await applyAction({ windowId, title: name, color, tabIds: sel.filter((t) => t.windowId === windowId).map((t) => t.id) });
          log(`created group ${gid} "${name}" in window ${windowId}`);
        }
        return;
      }
      case 'new': {
        const name = args.shift();
        need(name, 'usage: group new <name> [url…] [--window W] [--color C]');
        const color = validColor(o.color ?? colorFor(name));
        const created = await newTabs(args, o, state);
        const gid = await applyAction({ windowId: created[0].windowId, title: name, color, tabIds: created.map((t) => t.id) });
        return log(`created group ${gid} "${name}" with ${plural(created.length, 'new tab')} (${created.map((t) => t.id).join(' ')})`);
      }
      case 'add': {
        const g = resolveGroup(groups, args.shift() ?? '');
        const sel = pick(state, o, ids(args));
        await chrome('tabs.group', { tabIds: sel.map((t) => t.id), groupId: g.id });
        return log(`added ${plural(sel.length, 'tab')} to "${g.title}"`);
      }
      case 'rename': {
        const g = resolveGroup(groups, args.shift() ?? '');
        const title = args.join(' ');
        need(title, 'usage: group rename <group> <new name>');
        await chrome('tabGroups.update', g.id, { title });
        return log(`renamed group ${g.id} to "${title}"`);
      }
      case 'color': {
        const g = resolveGroup(groups, args.shift() ?? '');
        await chrome('tabGroups.update', g.id, { color: validColor(args[0]) });
        return log(`group ${g.id} is now ${args[0]}`);
      }
      case 'collapse':
      case 'expand': {
        const targets = o.all ? groups : [resolveGroup(groups, args[0] ?? '')];
        need(targets.length, 'no groups');
        for (const g of targets) await chrome('tabGroups.update', g.id, { collapsed: verb === 'collapse' });
        return log(`${verb}d ${plural(targets.length, 'group')}`);
      }
      case 'ungroup': {
        const g = resolveGroup(groups, args[0] ?? '');
        await chrome('tabs.ungroup', members(g).map((t) => t.id));
        return log(`ungrouped "${g.title}" (${plural(members(g).length, 'tab')})`);
      }
      case 'move': {
        const g = resolveGroup(groups, args[0] ?? '');
        need(o.window || o.index, 'usage: group move <group> [--window W] [--index N]');
        const props = { index: o.index != null ? Number(o.index) : -1 };
        if (o.window && o.window !== 'current') props.windowId = Number(o.window);
        await chrome('tabGroups.move', g.id, props);
        return log(`moved group ${g.id}`);
      }
      case 'close': {
        const g = resolveGroup(groups, args[0] ?? '');
        return closeTabs(members(g), o, log, `group "${g.title}"`);
      }
      default:
        throw new Error(`unknown group command "${verb}"`);
    }
  },

  async organize(args, o, log) {
    const mode = args.shift();
    const state = await load();
    const scoped = { ...state, tabs: o.window ? selectTabs(state, { window: o.window }) : state.tabs };
    let keyFn;
    let min = o.min != null ? Number(o.min) : 2;
    if (mode === 'site') {
      keyFn = siteKey(o.level ?? 'domain');
    } else if (mode === 'topic') {
      const file = o.rules ?? join(homedir(), '.config', 'helium-groups', 'topics.json');
      let rules;
      try {
        rules = JSON.parse(await readFile(file, 'utf8'));
      } catch (e) {
        throw new Error(`cannot read topic rules from ${file}: ${e.code ?? e.message}. See "hgroups --help" for the format.`);
      }
      keyFn = topicKey(rules);
      if (o.min == null) min = 1;
    } else throw new Error('usage: organize <site|topic> [options]');
    const actions = planGroupBy(scoped.tabs, state.groups, keyFn, { min, regroup: o.regroup });
    if (!actions.length) return log('nothing to organize');
    for (const a of actions) {
      log(`${a.groupId != null ? 'add to' : 'new group'} "${a.title}" (window ${a.windowId}, ${a.color}): ${plural(a.tabIds.length, 'tab')}`);
    }
    if (o['dry-run']) return log('dry run: nothing changed');
    for (const a of actions) await applyAction(a);
    log(`done: ${plural(actions.length, 'group')} touched`);
  },

  async sort(_a, o, log) {
    const by = o.by ?? 'domain';
    const state = await load();
    const tabs = o.window ? selectTabs(state, { window: o.window }) : state.tabs;
    const wins = [...new Set(tabs.map((t) => t.windowId))];
    for (const windowId of wins) {
      const wt = tabs.filter((t) => t.windowId === windowId).sort((a, b) => a.index - b.index);
      const plan = planSort(wt, state.groups, by);
      const want = [...wt.filter((t) => t.pinned).map((t) => t.id), ...plan.groups.flatMap((g) => g.tabIds), ...plan.ungrouped];
      let cur = wt.map((t) => t.id);
      if (cur.join() === want.join()) {
        log(`window ${windowId}: already sorted`);
        continue;
      }
      if (o['dry-run']) {
        log(`window ${windowId}: would reorder ${plural(wt.length, 'tab')} by ${by}`);
        continue;
      }
      const place = (ids, at) => {
        cur = cur.filter((i) => !ids.includes(i));
        cur.splice(at, 0, ...ids);
      };
      let pos = plan.pinnedCount;
      const starts = [];
      for (const g of plan.groups) {
        const ids = cur.filter((i) => g.tabIds.includes(i));
        if (cur.slice(pos, pos + ids.length).join() !== ids.join()) {
          await chrome('tabGroups.move', g.id, { index: pos });
          place(ids, pos);
        }
        starts.push(pos);
        pos += ids.length;
      }
      for (const [k, g] of plan.groups.entries()) {
        for (const [i, id] of g.tabIds.entries()) {
          if (cur[starts[k] + i] !== id) {
            await chrome('tabs.move', id, { index: starts[k] + i });
            place([id], starts[k] + i);
          }
        }
      }
      for (const [i, id] of plan.ungrouped.entries()) {
        if (cur[pos + i] !== id) {
          await chrome('tabs.move', id, { index: pos + i });
          place([id], pos + i);
        }
      }
      const after = (await chrome('tabs.query', { windowId })).sort((a, b) => a.index - b.index).map((t) => t.id);
      log(after.join() === want.join() ? `window ${windowId}: sorted by ${by}` : `window ${windowId}: sorted, but Chrome's final order differs from the plan (groups may have interfered)`);
    }
  },

  async status(_a, _o, log) {
    const s = await daemonStatus();
    if (!s) return log('daemon: not running (it starts automatically on the next command)');
    log(`daemon: running (pid ${s.pid})`);
    log(`extension: ${s.connected ? 'connected' : 'NOT connected — run `hgroups extension` for setup'}`);
  },

  async __complete(args, _o, log) {
    try {
      const { tabs, groups } = await load();
      if (args[0] === 'groups') for (const g of groups) log(`${g.id}\t${g.title || ''}`);
      if (args[0] === 'tabs') for (const t of tabs) log(`${t.id}\t${(t.title || '').replace(/\s+/g, ' ')}`);
    } catch {}
  },

  async completions(args, _o, log) {
    const files = { bash: 'hgroups.bash', zsh: '_hgroups' };
    const shell = args[0];
    need(files[shell], 'usage: hgroups completions <bash|zsh>   (e.g. eval "$(hgroups completions bash)")');
    const text = await readFile(fileURLToPath(new URL(`../completions/${files[shell]}`, import.meta.url)), 'utf8');
    process.stdout.write(text);
  },

  async extension(_a, _o, log) {
    const dir = fileURLToPath(new URL('../extension', import.meta.url));
    log(`Extension folder: ${dir}\n\n1. Open chrome://extensions and enable Developer mode\n2. Click "Load unpacked" and choose the folder above\n3. Run: hgroups status`);
  },

  async mcp() {
    const { serve } = await import('./mcp.js');
    await serve();
  },

  async daemon(args, _o, log) {
    if (args[0] === 'stop') return log((await stopDaemon()) ? 'daemon stopped' : 'daemon was not running');
    await startDaemon();
    log(`hgroups daemon listening on 127.0.0.1`);
    await new Promise(() => {});
  },
};

export async function main(argv, log = console.log) {
  const { values: o, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  const cmd = positionals.shift();
  if (!cmd || o.help || cmd === 'help') return log(HELP);
  const fn = sub[{ ls: 'tabs', list: 'tabs' }[cmd] ?? cmd];
  need(fn, `unknown command "${cmd}" (try --help)`);
  await fn(positionals, o, log);
}
