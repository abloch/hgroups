import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDaemon } from '../src/daemon.js';
import { createBrowser, connect } from './mock-chrome.js';

const PORT = 47900 + Math.floor(Math.random() * 90);
const BIN = fileURLToPath(new URL('../bin/hgroups.js', import.meta.url));
let server, browser, link;

const seed = () => ({
  windows: [
    { id: 1, focused: true, tabs: [
      { id: 11, url: 'https://github.com/a', title: 'gh a', active: true },
      { id: 12, url: 'https://news.ycombinator.com/', title: 'HN' },
      { id: 13, url: 'https://github.com/b', title: 'gh b' },
      { id: 14, url: 'https://docs.google.com/d', title: 'doc' },
      { id: 15, url: 'https://mail.google.com/', title: 'mail' },
      { id: 16, url: 'https://github.com/a#frag', title: 'gh a again' },
      { id: 17, url: 'chrome://newtab/', title: 'New Tab' },
    ] },
    { id: 2, tabs: [
      { id: 21, url: 'https://github.com/c', title: 'gh c' },
      { id: 22, url: 'https://example.org/', title: 'ex' },
    ] },
  ],
});

const hg = (...args) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [BIN, ...args], { env: { ...process.env, HGROUPS_PORT: String(PORT), HOME: tmpdir() }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => (stdout += d));
    p.stderr.on('data', (d) => (stderr += d));
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });

const raw = (headers, path = '/call', method = 'POST') =>
  new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path, method, headers }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    r.on('error', reject);
    r.end('{}');
  });

before(async () => {
  process.env.HGROUPS_PORT = String(PORT);
  server = await startDaemon({ port: PORT });
});
after(() => { link?.stop(); server.closeAllConnections(); server.close(); });
beforeEach(async () => {
  link?.stop();
  browser = createBrowser(seed());
  link = connect(PORT, browser);
  await new Promise((r) => setTimeout(r, 100));
});

test('reports a clear error when the extension is not connected', async () => {
  link.stop();
  const s = await startDaemon({ port: PORT + 100 }); // fresh daemon, never polled
  const p = spawn(process.execPath, [BIN, 'tabs'], { env: { ...process.env, HGROUPS_PORT: String(PORT + 100) }, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => (err += d));
  const code = await new Promise((r) => p.on('close', r));
  s.closeAllConnections(); s.close();
  assert.equal(code, 1);
  assert.match(err, /extension is not connected/);
});

test('rejects requests from web pages and rebinding hosts', async () => {
  assert.equal(await raw({ 'x-hgroups': '1', origin: 'https://evil.example' }), 403);
  assert.equal(await raw({ 'x-hgroups': '1', host: 'evil.example' }), 403);
  assert.equal(await raw({}), 403);
  assert.equal(await raw({ origin: 'https://evil.example' }, '/poll'), 403);
});

test('tabs list, json, search and filters', async () => {
  let r = await hg('tabs');
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Window 1 \(7 tabs\)/);
  assert.match(r.stdout, /Window 2 \(2 tabs\)/);
  r = await hg('tabs', 'search', 'gh');
  assert.equal((r.stdout.match(/github\.com/g) || []).length, 4);
  r = await hg('tabs', '--domain', 'google.com', '--json');
  assert.deepEqual(JSON.parse(r.stdout).map((t) => t.id), [14, 15]);
  r = await hg('tabs', '-w', '2', '--json');
  assert.equal(JSON.parse(r.stdout).length, 2);
});

test('organize site: dry run changes nothing, real run groups per window', async () => {
  let r = await hg('organize', 'site', '--dry-run');
  assert.match(r.stdout, /new group "github"/);
  assert.equal(browser.groups().length, 0);
  r = await hg('organize', 'site');
  assert.equal(r.code, 0, r.stderr);
  const gs = browser.groups();
  assert.deepEqual(gs.map((g) => `${g.windowId}:${g.title}`).sort(), ['1:github', '1:google']);
  assert.equal(browser.groupOf(11), browser.groupOf(16));
  assert.equal(browser.groupOf(12), -1);
  assert.equal(browser.groupOf(21), -1); // single github tab in window 2, below --min
  r = await hg('organize', 'site', '--min', '1', '-w', '2');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.groups().length, 4);
  r = await hg('organize', 'site');
  assert.match(r.stdout, /nothing to organize/);
});

test('organize topic uses rules file', async () => {
  const f = join(mkdtempSync(join(tmpdir(), 'hg-')), 'topics.json');
  writeFileSync(f, JSON.stringify({ Code: { match: ['github.com'], color: 'blue' }, Mail: ['/mail\\./'] }));
  const r = await hg('organize', 'topic', '--rules', f);
  assert.equal(r.code, 0, r.stderr);
  const code = browser.groups().find((g) => g.title === 'Code');
  assert.equal(code.color, 'blue');
  assert.equal(browser.groupOf(13), code.id);
  assert.ok(browser.groups().some((g) => g.title === 'Mail'));
});

test('group create/rename/color/collapse/move/ungroup', async () => {
  let r = await hg('group', 'create', 'Read', '12', '14', '--color', 'red');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.groups()[0].title, 'Read');
  r = await hg('group', 'rename', 'read', 'Reading');
  assert.equal(browser.groups()[0].title, 'Reading');
  await hg('group', 'color', 'Reading', 'cyan');
  assert.equal(browser.groups()[0].color, 'cyan');
  r = await hg('group', 'color', 'Reading', 'mauve');
  assert.equal(r.code, 1);
  await hg('group', 'collapse', '--all');
  assert.equal(browser.groups()[0].collapsed, true);
  await hg('group', 'add', 'Reading', '15');
  assert.equal(browser.groupOf(15), browser.groups()[0].id);
  await hg('group', 'move', 'Reading', '--index', '0');
  assert.equal(browser.order(1)[0], 12);
  await hg('group', 'ungroup', 'Reading');
  assert.equal(browser.groups().length, 0);
});

test('tabs move to group and to another window', async () => {
  await hg('group', 'create', 'G', '11');
  let r = await hg('tabs', 'move', '12', '--to-group', 'G');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.groupOf(12), browser.groupOf(11));
  r = await hg('tabs', 'move', '22', '--window', '1', '--index', '0');
  assert.equal(browser.order(1)[0], 22);
});

test('tabs new opens tabs, optionally in a group and window', async () => {
  let r = await hg('tabs', 'new', 'example.com/x');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.tabCount(), 10);
  r = await hg('tabs', '--match', 'https://example.com/x', '--json');
  assert.equal(JSON.parse(r.stdout).length, 1);
  await hg('group', 'create', 'G', '11');
  r = await hg('tabs', 'new', 'https://a.test/', '--group', 'G', '--window', '1');
  assert.equal(r.code, 0, r.stderr);
  const tab = (await hg('tabs', '--match', 'a.test', '--json')).stdout;
  assert.equal(JSON.parse(tab)[0].groupId, browser.groups()[0].id);
  r = await hg('tabs', 'new', '--window', '2');
  assert.equal(browser.order(2).length, 3);
});

test('group new creates a group around new tabs', async () => {
  const r = await hg('group', 'new', 'Fresh', 'a.test', 'b.test', '--color', 'green');
  assert.equal(r.code, 0, r.stderr);
  const g = browser.groups().find((x) => x.title === 'Fresh');
  assert.equal(g.color, 'green');
  assert.equal(browser.tabCount(), 11);
  const blank = await hg('group', 'new', 'Blank');
  assert.equal(blank.code, 0, blank.stderr);
  assert.equal(browser.groups().length, 2);
});

test('tabs move --to-group none takes tabs out of their group; tab rename is refused', async () => {
  await hg('group', 'create', 'G', '11', '12');
  let r = await hg('tabs', 'move', '12', '--to-group', 'none');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.groupOf(12), -1);
  assert.equal(browser.groupOf(11), browser.groups()[0].id);
  r = await hg('tabs', 'rename', '11', 'x');
  assert.equal(r.code, 1);
  assert.match(r.stderr, /cannot be renamed/);
});

test('__complete lists live group and tab names for shell completion', async () => {
  await hg('group', 'create', 'My Reading', '11');
  let r = await hg('__complete', 'groups');
  assert.match(r.stdout, /^\d+\tMy Reading$/m);
  r = await hg('__complete', 'tabs');
  assert.match(r.stdout, /^11\tgh a$/m);
});

test('completions prints the shell scripts and rejects unknown shells', async () => {
  let r = await hg('completions', 'bash');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /complete -o default -F _hgroups hgroups/);
  r = await hg('completions', 'zsh');
  assert.match(r.stdout, /^#compdef hgroups/);
  r = await hg('completions', 'fish');
  assert.equal(r.code, 1);
  assert.match(r.stderr, /usage: hgroups completions/);
});

test('closing needs confirmation: refused without --yes when not interactive', async () => {
  let r = await hg('tabs', 'close', '--domain', 'github.com');
  assert.equal(r.code, 1);
  assert.match(r.stderr, /--yes/);
  assert.equal(browser.tabCount(), 9);
  r = await hg('tabs', 'close', '--domain', 'github.com', '--dry-run');
  assert.equal(r.code, 0);
  assert.equal(browser.tabCount(), 9);
  r = await hg('tabs', 'close', '--domain', 'github.com', '--yes');
  assert.equal(browser.tabCount(), 5);
});

test('closing requires an explicit selector', async () => {
  const r = await hg('tabs', 'close', '--yes');
  assert.equal(r.code, 1);
  assert.match(r.stderr, /no tabs selected/);
  assert.equal(browser.tabCount(), 9);
});

test('dedupe closes only duplicate urls (ignoring fragment), keeps active', async () => {
  const r = await hg('tabs', 'dedupe', '--yes');
  assert.equal(r.code, 0, r.stderr);
  assert.equal(browser.has(16), false);
  assert.equal(browser.has(11), true);
  assert.equal(browser.tabCount(), 8);
});

test('sort by domain puts groups first and orders tabs', async () => {
  await hg('group', 'create', 'Z', '12', '17');
  await hg('group', 'create', 'A', '15');
  const r = await hg('sort', '--by', 'domain', '-w', '1');
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /sorted by domain/);
  const o = browser.order(1);
  // group A (15), group Z (12,17 sorted: news.ycombinator.com, then chrome:// without host last), then github, google
  assert.deepEqual(o, [15, 12, 17, 11, 16, 13, 14]);
  const again = await hg('sort', '--by', 'domain', '-w', '1');
  assert.match(again.stdout, /already sorted/);
});

test('sort by title without groups', async () => {
  const r = await hg('sort', '--by', 'title', '-w', '1');
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(browser.titles(1), [...browser.titles(1)].sort((a, b) => a.localeCompare(b)));
});

test('unknown things fail with a message', async () => {
  assert.equal((await hg('nope')).code, 1);
  assert.equal((await hg('group', 'rename', 'missing', 'x')).code, 1);
  assert.equal((await hg('tabs', 'focus', '9999')).code, 1);
});
