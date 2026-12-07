import readline from 'node:readline';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { main } from './commands.js';
import { GROUP_COLORS } from './plan.js';

const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_CLOSE = 50;

export const INSTRUCTIONS = `hgroups lets you inspect and organize the user's open browser tabs and tab groups (Chromium-based browser, via a companion extension). It acts on the user's live browser, so work carefully.

Workflow
- Start with list_tabs and list_groups to see the current state. Tab ids and group ids change when tabs are closed or the browser restarts, so never reuse ids from an earlier conversation; list again first.
- Tab-level tools take explicit tab ids. To act on many tabs, find them with list_tabs (filters: query, domain, group, window), then pass their ids.
- Groups can be named by id or by (partial) title. If a title is ambiguous the tool says so; use the id then.
- Prefer a preview first for bulk changes: organize_tabs and sort_tabs accept dry_run. Show the user the plan when it touches many tabs.
- Windows are separate: a group lives in one window and tabs can only be grouped within their window.

Closing tabs (destructive, cannot be undone)
- Only close_tabs closes tabs, and only the tab ids you name. There is no "close everything matching" and no closing by group; list the tabs first and pass their ids.
- Close a tab only when the user asked for it, or asked for a clear category ("close the duplicates", "close my Hacker News tabs"). Never close tabs to tidy up on your own initiative.
- Before closing, tell the user which tabs (titles and URLs) you are about to close, unless they already named them exactly. Use find_duplicates to see duplicate tabs without closing anything.
- Do not close pinned tabs or the active tab of a window unless the user explicitly asked for that tab.
- At most ${MAX_CLOSE} tabs per close_tabs call.

Other notes
- Tabs cannot be renamed (the title comes from the page). Groups can.
- Group colors: ${GROUP_COLORS.join(', ')}.
- If a tool reports that the extension is not connected, tell the user to open the browser and load the hgroups extension (\`hgroups extension\` shows how); retrying will not help until then.`;

const fail = (msg) => {
  throw new Error(msg);
};

function tabIds(v, name = 'tab_ids', max = Infinity) {
  if (!Array.isArray(v) || !v.length) fail(`${name} must be a non-empty array of tab ids`);
  if (v.length > max) fail(`${name} has ${v.length} ids; at most ${max} are allowed per call`);
  if (!v.every((i) => Number.isInteger(i) && i >= 0)) fail(`${name} must contain only non-negative integers`);
  return [...new Set(v)].map(String);
}

function text(v, name, { required = true } = {}) {
  if (v == null || v === '') {
    if (required) fail(`${name} is required`);
    return undefined;
  }
  if (typeof v !== 'string' && !Number.isInteger(v)) fail(`${name} must be a string`);
  return String(v);
}

function windowRef(v) {
  if (v == null) return undefined;
  if (v === 'current' || Number.isInteger(v)) return String(v);
  return fail('window must be a window id (integer) or "current"');
}

function intOpt(v, name) {
  if (v == null) return undefined;
  if (!Number.isInteger(v) || v < 0) fail(`${name} must be a non-negative integer`);
  return String(v);
}

function urls(v) {
  if (!Array.isArray(v) || !v.length) fail('urls must be a non-empty array');
  return v.map((u) => {
    if (typeof u !== 'string' || !u.trim()) fail('urls must be non-empty strings');
    const s = u.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^https?:/i.test(s)) fail(`only http and https URLs can be opened (got "${s}")`);
    return s;
  });
}

const opt = (flag, v) => (v == null || v === false ? [] : v === true ? [`--${flag}`] : [`--${flag}=${v}`]);

// argv for main(): command words, then options (as --flag=value so values may start with "-"), then "--" and positionals.
const cli = (words, opts = [], positionals = []) => [...words, ...opts.flat(), '--', ...positionals];

const idsSchema = (description) => ({ type: 'array', items: { type: 'integer', minimum: 0 }, minItems: 1, description });
const groupSchema = { type: ['string', 'integer'], description: 'Group id, or (partial) group title' };
const windowSchema = { type: ['integer', 'string'], description: 'Window id, or "current" for the focused window' };
const colorSchema = { type: 'string', enum: GROUP_COLORS, description: 'Group color' };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

const READ = { readOnlyHint: true, openWorldHint: false };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

export const TOOLS = [
  {
    name: 'list_tabs',
    title: 'List or search tabs',
    description: 'List open tabs as a tree per window with their group, id and URL. All filters are optional and combined with AND. Same output as `hgroups tabs`.',
    inputSchema: obj({
      query: { type: 'string', description: 'Text to find in title or URL (case-insensitive), or /regex/' },
      domain: { type: 'string', description: 'Only tabs on this domain, e.g. github.com (subdomains included)' },
      group: { type: ['string', 'integer'], description: 'Only tabs in this group (id or title), or "none" for ungrouped tabs' },
      window: windowSchema,
    }),
    annotations: READ,
    argv: (a) => cli(['tabs', 'list'], [opt('match', text(a.query, 'query', { required: false })), opt('domain', text(a.domain, 'domain', { required: false })), opt('group', text(a.group, 'group', { required: false })), opt('window', windowRef(a.window))]),
  },
  {
    name: 'list_groups',
    title: 'List tab groups',
    description: 'List tab groups with id, title, color, window and tab count. Same output as `hgroups groups`.',
    inputSchema: obj({}),
    annotations: READ,
    argv: () => cli(['groups']),
  },
  {
    name: 'find_duplicates',
    title: 'Find duplicate tabs',
    description: 'Show tabs whose URL duplicates another tab (fragments ignored; one tab per URL is kept). Read-only: nothing is closed. Pass the resulting ids to close_tabs if the user wants them closed.',
    inputSchema: obj({ window: windowSchema }),
    annotations: READ,
    argv: (a) => cli(['tabs', 'dedupe'], [opt('dry-run', true), opt('window', windowRef(a.window))]),
  },
  {
    name: 'open_tabs',
    title: 'Open new tabs',
    description: 'Open new background tabs, optionally in a window and/or added to an existing group. Only http and https URLs are allowed.',
    inputSchema: obj({ urls: { type: 'array', items: { type: 'string' }, minItems: 1 }, window: windowSchema, group: groupSchema }, ['urls']),
    annotations: WRITE,
    argv: (a) => cli(['tabs', 'new'], [opt('window', windowRef(a.window)), opt('group', text(a.group, 'group', { required: false }))], urls(a.urls)),
  },
  {
    name: 'focus_tab',
    title: 'Focus a tab',
    description: 'Switch the browser to a tab (activates it and raises its window). This changes what the user is looking at; use only when asked.',
    inputSchema: obj({ tab_id: { type: 'integer', minimum: 0 } }, ['tab_id']),
    annotations: WRITE,
    argv: (a) => cli(['tabs', 'focus'], [], tabIds([a.tab_id], 'tab_id', 1)),
  },
  {
    name: 'create_group',
    title: 'Group tabs into a new group',
    description: 'Put the given tabs into a new named group (one group per window if the tabs span windows).',
    inputSchema: obj({ name: { type: 'string' }, tab_ids: idsSchema('Tabs to group'), color: colorSchema }, ['name', 'tab_ids']),
    annotations: WRITE,
    argv: (a) => cli(['group', 'create'], [opt('color', text(a.color, 'color', { required: false }))], [text(a.name, 'name'), ...tabIds(a.tab_ids)]),
  },
  {
    name: 'add_to_group',
    title: 'Add tabs to an existing group',
    description: 'Add tabs to an existing group (the tabs are moved into the group\'s window).',
    inputSchema: obj({ group: groupSchema, tab_ids: idsSchema('Tabs to add') }, ['group', 'tab_ids']),
    annotations: WRITE,
    argv: (a) => cli(['group', 'add'], [], [text(a.group, 'group'), ...tabIds(a.tab_ids)]),
  },
  {
    name: 'ungroup_tabs',
    title: 'Take tabs out of their groups',
    description: 'Remove the given tabs from their groups. The tabs stay open.',
    inputSchema: obj({ tab_ids: idsSchema('Tabs to ungroup') }, ['tab_ids']),
    annotations: WRITE,
    argv: (a) => cli(['tabs', 'ungroup'], [], tabIds(a.tab_ids)),
  },
  {
    name: 'ungroup_group',
    title: 'Dissolve a group',
    description: 'Remove all tabs from a group, which dissolves it. The tabs stay open.',
    inputSchema: obj({ group: groupSchema }, ['group']),
    annotations: WRITE,
    argv: (a) => cli(['group', 'ungroup'], [], [text(a.group, 'group')]),
  },
  {
    name: 'rename_group',
    title: 'Rename a group',
    description: 'Change a group\'s title.',
    inputSchema: obj({ group: groupSchema, name: { type: 'string' } }, ['group', 'name']),
    annotations: WRITE,
    argv: (a) => cli(['group', 'rename'], [], [text(a.group, 'group'), text(a.name, 'name')]),
  },
  {
    name: 'set_group_color',
    title: 'Recolor a group',
    description: 'Change a group\'s color.',
    inputSchema: obj({ group: groupSchema, color: colorSchema }, ['group', 'color']),
    annotations: WRITE,
    argv: (a) => cli(['group', 'color'], [], [text(a.group, 'group'), text(a.color, 'color')]),
  },
  {
    name: 'collapse_groups',
    title: 'Collapse or expand groups',
    description: 'Collapse or expand one group, or every group with all=true.',
    inputSchema: obj({ group: groupSchema, all: { type: 'boolean' }, collapsed: { type: 'boolean', description: 'true to collapse, false to expand (default true)' } }),
    annotations: WRITE,
    argv: (a) => {
      if (!a.all && a.group == null) fail('give group, or all=true');
      return cli(['group', a.collapsed === false ? 'expand' : 'collapse'], [opt('all', a.all === true)], a.all ? [] : [text(a.group, 'group')]);
    },
  },
  {
    name: 'move_group',
    title: 'Move a group',
    description: 'Move a whole group to another window and/or position.',
    inputSchema: obj({ group: groupSchema, window: windowSchema, index: { type: 'integer', minimum: 0 } }, ['group']),
    annotations: WRITE,
    argv: (a) => {
      if (a.window == null && a.index == null) fail('give window and/or index');
      return cli(['group', 'move'], [opt('window', windowRef(a.window)), opt('index', intOpt(a.index, 'index'))], [text(a.group, 'group')]);
    },
  },
  {
    name: 'move_tabs',
    title: 'Move tabs',
    description: 'Move tabs to another window and/or position, or into a group (to_group="none" takes them out of their group).',
    inputSchema: obj({ tab_ids: idsSchema('Tabs to move'), window: windowSchema, index: { type: 'integer', minimum: 0 }, to_group: { type: ['string', 'integer'], description: 'Group id or title, or "none"' } }, ['tab_ids']),
    annotations: WRITE,
    argv: (a) => {
      if (a.window == null && a.index == null && a.to_group == null) fail('give window, index and/or to_group');
      return cli(['tabs', 'move'], [opt('window', windowRef(a.window)), opt('index', intOpt(a.index, 'index')), opt('to-group', text(a.to_group, 'to_group', { required: false }))], tabIds(a.tab_ids));
    },
  },
  {
    name: 'pin_tabs',
    title: 'Pin or unpin tabs',
    description: 'Pin or unpin tabs. Pinning takes a tab out of its group.',
    inputSchema: obj({ tab_ids: idsSchema('Tabs'), pinned: { type: 'boolean', description: 'true to pin (default), false to unpin' } }, ['tab_ids']),
    annotations: WRITE,
    argv: (a) => cli(['tabs', a.pinned === false ? 'unpin' : 'pin'], [], tabIds(a.tab_ids)),
  },
  {
    name: 'organize_tabs',
    title: 'Group tabs automatically',
    description: 'Create groups automatically: mode "site" groups tabs by website; mode "topic" uses the user\'s topic rules file (~/.config/helium-groups/topics.json). Existing groups are kept unless regroup=true, which also moves already-grouped tabs. Use dry_run=true to preview. Same as `hgroups organize`.',
    inputSchema: obj({
      mode: { type: 'string', enum: ['site', 'topic'] },
      level: { type: 'string', enum: ['domain', 'host'], description: 'site mode: group by registrable domain (default) or full host' },
      min: { type: 'integer', minimum: 1, description: 'Minimum tabs for a new group (default 2 for site, 1 for topic)' },
      regroup: { type: 'boolean' },
      window: windowSchema,
      dry_run: { type: 'boolean', description: 'Only show what would change' },
    }, ['mode']),
    annotations: WRITE,
    argv: (a) => {
      if (a.mode !== 'site' && a.mode !== 'topic') fail('mode must be "site" or "topic"');
      return cli(['organize', a.mode], [opt('level', a.level != null ? text(a.level, 'level') : undefined), opt('min', intOpt(a.min, 'min')), opt('regroup', a.regroup === true), opt('window', windowRef(a.window)), opt('dry-run', a.dry_run === true)]);
    },
  },
  {
    name: 'sort_tabs',
    title: 'Sort tabs',
    description: 'Reorder tabs within each window: pinned tabs first, then groups, then ungrouped tabs, each sorted by the chosen key. Use dry_run=true to preview. Same as `hgroups sort`.',
    inputSchema: obj({ by: { type: 'string', enum: ['domain', 'title', 'url', 'accessed'], description: 'Default: domain' }, window: windowSchema, dry_run: { type: 'boolean' } }),
    annotations: WRITE,
    argv: (a) => cli(['sort'], [opt('by', a.by != null ? text(a.by, 'by') : undefined), opt('window', windowRef(a.window)), opt('dry-run', a.dry_run === true)]),
  },
  {
    name: 'close_tabs',
    title: 'Close tabs',
    description: `DESTRUCTIVE: closes exactly the tabs with the given ids (at most ${MAX_CLOSE}); closed tabs cannot be restored by this server. Only call this for tabs the user asked to close, after telling them which tabs will be closed. Unknown ids make the whole call fail without closing anything. Returns the titles and URLs of the closed tabs.`,
    inputSchema: obj({ tab_ids: idsSchema(`Ids of the tabs to close (at most ${MAX_CLOSE})`) }, ['tab_ids']),
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    argv: (a) => cli(['tabs', 'close'], [opt('yes', true)], tabIds(a.tab_ids, 'tab_ids', MAX_CLOSE)),
  },
];

const byName = new Map(TOOLS.map((t) => [t.name, t]));

export async function callTool(name, args = {}, run = main) {
  const tool = byName.get(name);
  if (!tool) fail(`unknown tool "${name}"`);
  if (args === null || typeof args !== 'object' || Array.isArray(args)) fail('arguments must be an object');
  const known = Object.keys(tool.inputSchema.properties);
  const extra = Object.keys(args).filter((k) => !known.includes(k));
  if (extra.length) fail(`unknown argument(s): ${extra.join(', ')}`);
  const lines = [];
  await run(tool.argv(args), (s) => lines.push(String(s)));
  return lines.join('\n') || 'done';
}

async function version() {
  try {
    return JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).version;
  } catch {
    return '0.0.0';
  }
}

export function createServer({ run = main } = {}) {
  let queue = Promise.resolve();

  async function handle(msg) {
    const { id, method, params } = msg;
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: 'hgroups', title: 'hgroups: browser tabs and groups', version: await version() },
          instructions: INSTRUCTIONS,
        };
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) };
      case 'tools/call':
        try {
          return { content: [{ type: 'text', text: await callTool(params?.name, params?.arguments ?? {}, run) }] };
        } catch (e) {
          return { content: [{ type: 'text', text: e.message }], isError: true };
        }
      default: {
        const err = new Error(`method not found: ${method}`);
        err.code = -32601;
        throw err;
      }
    }
  }

  // Returns the JSON-RPC response for one incoming message, or null when none is due.
  function receive(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return Promise.resolve({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
      return Promise.resolve(msg?.id !== undefined && msg?.method === undefined ? null : { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'invalid request' } });
    }
    const isRequest = msg.id !== undefined && msg.id !== null;
    const work = queue.then(() => handle(msg));
    queue = work.catch(() => {});
    if (!isRequest) return work.then(() => null, () => null);
    return work.then(
      (result) => ({ jsonrpc: '2.0', id: msg.id, result }),
      (e) => ({ jsonrpc: '2.0', id: msg.id, error: { code: e.code ?? -32603, message: e.message } }),
    );
  }

  return { receive };
}

export function serve({ input = process.stdin, output = process.stdout } = {}) {
  const server = createServer();
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  const pending = new Set();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    const p = server.receive(line).then((res) => {
      if (res) output.write(JSON.stringify(res) + '\n');
    });
    pending.add(p);
    p.finally(() => pending.delete(p));
  });
  return new Promise((resolve) => rl.on('close', () => Promise.all(pending).then(resolve)));
}
