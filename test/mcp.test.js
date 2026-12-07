import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { startDaemon } from '../src/daemon.js';
import { TOOLS, INSTRUCTIONS } from '../src/mcp.js';
import { createBrowser, connect } from './mock-chrome.js';

const PORT = 47500 + Math.floor(Math.random() * 90);
const BIN = fileURLToPath(new URL('../bin/hgroups.js', import.meta.url));
let server, browser, link, proc, buf, waiters, nextId;

const seed = () => ({
  windows: [
    { id: 1, focused: true, tabs: [
      { id: 11, url: 'https://github.com/a', title: 'gh a', active: true },
      { id: 12, url: 'https://news.ycombinator.com/', title: 'HN' },
      { id: 13, url: 'https://github.com/b', title: 'gh b' },
      { id: 16, url: 'https://github.com/a#frag', title: 'gh a again' },
    ] },
    { id: 2, tabs: [{ id: 21, url: 'https://github.com/c', title: 'gh c' }] },
  ],
});

function startClient() {
  proc = spawn(process.execPath, [BIN, 'mcp'], { env: { ...process.env, HGROUPS_PORT: String(PORT), HOME: tmpdir() }, stdio: ['pipe', 'pipe', 'pipe'] });
  buf = '';
  waiters = new Map();
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiters.get(msg.id)?.(msg);
    }
  });
}

const rpc = (method, params) =>
  new Promise((resolve) => {
    const id = nextId++;
    waiters.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result;
const textOf = (r) => r.content[0].text;

before(async () => {
  process.env.HGROUPS_PORT = String(PORT);
  server = await startDaemon({ port: PORT });
});
after(() => { link?.stop(); server.closeAllConnections(); server.close(); });
beforeEach(async () => {
  proc?.kill();
  link?.stop();
  browser = createBrowser(seed());
  link = connect(PORT, browser);
  nextId = 1;
  startClient();
  await new Promise((r) => setTimeout(r, 100));
});
after(() => proc?.kill());

test('initialize returns instructions and tools are listed', async () => {
  const init = (await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result;
  assert.equal(init.protocolVersion, '2025-03-26');
  assert.equal(init.serverInfo.name, 'hgroups');
  assert.equal(init.instructions, INSTRUCTIONS);
  assert.match(init.instructions, /close_tabs/);
  const { tools } = (await rpc('tools/list')).result;
  assert.deepEqual(tools.map((t) => t.name), TOOLS.map((t) => t.name));
  assert.ok(tools.every((t) => t.description && t.inputSchema.type === 'object'));
  assert.equal(tools.find((t) => t.name === 'close_tabs').annotations.destructiveHint, true);
  assert.equal((await rpc('nope')).error.code, -32601);
  assert.equal((await rpc('ping')).result && 'ok', 'ok');
});

test('list_tabs and list_groups match the CLI output', async () => {
  let r = await call('list_tabs', {});
  assert.match(textOf(r), /Window 1 \(4 tabs\)/);
  r = await call('list_tabs', { query: 'gh', window: 1 });
  assert.equal((textOf(r).match(/github\.com/g) || []).length, 3);
  r = await call('list_tabs', { domain: 'ycombinator.com' });
  assert.match(textOf(r), /HN/);
  assert.equal(textOf(await call('list_groups', {})), 'no groups');
});

test('group, rename, sort and organize through tools', async () => {
  let r = await call('create_group', { name: '--weird', tab_ids: [11, 13], color: 'red' });
  assert.equal(r.isError, undefined, textOf(r));
  assert.equal(browser.groups()[0].title, '--weird');
  assert.equal(browser.groupOf(11), browser.groupOf(13));
  await call('rename_group', { group: '--weird', name: 'Code' });
  assert.equal(browser.groups()[0].title, 'Code');
  await call('add_to_group', { group: 'Code', tab_ids: [16] });
  assert.equal(browser.groupOf(16), browser.groupOf(11));
  r = await call('organize_tabs', { mode: 'site', dry_run: true, min: 1 });
  assert.match(textOf(r), /dry run/);
  assert.equal(browser.groups().length, 1);
  r = await call('sort_tabs', { by: 'title', dry_run: true });
  assert.equal(r.isError, undefined, textOf(r));
  r = await call('open_tabs', { urls: ['example.com'], group: 'Code' });
  assert.equal(r.isError, undefined, textOf(r));
  assert.equal(browser.tabCount(), 6);
});

test('only http(s) urls can be opened', async () => {
  const r = await call('open_tabs', { urls: ['javascript:alert(1)'] });
  assert.equal(r.isError, true);
  assert.match(textOf(r), /only http and https/);
  assert.equal(browser.tabCount(), 5);
});

test('close_tabs closes exactly the named tabs and nothing else', async () => {
  let r = await call('find_duplicates', {});
  assert.match(textOf(r), /gh a again/);
  assert.equal(browser.tabCount(), 5);
  r = await call('close_tabs', { tab_ids: [16, 12] });
  assert.equal(r.isError, undefined, textOf(r));
  assert.match(textOf(r), /closed 2 tabs/);
  assert.equal(browser.has(16) || browser.has(12), false);
  assert.equal(browser.tabCount(), 3);
});

test('close_tabs refuses anything but explicit valid ids', async () => {
  for (const args of [{}, { tab_ids: [] }, { tab_ids: 'all' }, { tab_ids: ['11'] }, { tab_ids: [1.5] }, { tab_ids: [11], match: 'gh' }, { tab_ids: [11], all: true }, { tab_ids: [11, 999] }, { tab_ids: Array.from({ length: 51 }, (_, i) => i) }]) {
    const r = await call('close_tabs', args);
    assert.equal(r.isError, true, JSON.stringify(args));
  }
  assert.equal(browser.tabCount(), 5);
});

test('unknown tools and malformed arguments are reported as tool errors', async () => {
  assert.equal((await call('format_disk', {})).isError, true);
  assert.equal((await call('list_tabs', { window: 'x' })).isError, true);
  assert.equal((await call('move_tabs', { tab_ids: [11] })).isError, true);
  assert.equal(browser.tabCount(), 5);
});
