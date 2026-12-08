// Renders the Chrome Web Store screenshots (1280x800) from the real hgroups CLI.
// The CLI and daemon are the real code; the browser is the in-memory fake used by the tests,
// seeded with sample tabs, so no personal browsing data ends up in the images.
// Usage: node store/screenshots.mjs   (needs Google Chrome for rendering)
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDaemon } from '../src/daemon.js';
import { createBrowser, connect } from '../test/mock-chrome.js';

const BIN = fileURLToPath(new URL('../bin/hgroups.js', import.meta.url));
const OUT = fileURLToPath(new URL('./screenshots/', import.meta.url));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 47700 + Math.floor(Math.random() * 90);

const t = (id, url, title, extra = {}) => ({ id, url, title, ...extra });
const seed = () => ({
  windows: [
    { id: 1, focused: true, tabs: [
      t(11, 'https://github.com/acme/api/pull/42', 'Pull request #42 · acme/api', { active: true }),
      t(12, 'https://github.com/acme/api/issues', 'Issues · acme/api'),
      t(13, 'https://github.com/acme/web', 'acme/web: marketing site'),
      t(14, 'https://stackoverflow.com/questions/1', 'How to debounce in JavaScript'),
      t(15, 'https://stackoverflow.com/questions/2', 'Service workers explained'),
      t(16, 'https://docs.google.com/document/d/q3', 'Q3 planning'),
      t(17, 'https://docs.google.com/spreadsheets/d/b', 'Budget 2027'),
      t(18, 'https://mail.google.com/mail/u/0/', 'Inbox (3)'),
      t(19, 'https://developer.mozilla.org/en-US/docs/Web/API/chrome.tabs', 'tabs API reference'),
      t(20, 'https://github.com/acme/api/pull/42#discussion', 'Pull request #42 · acme/api'),
    ] },
    { id: 2, tabs: [
      t(31, 'https://arxiv.org/abs/2401.00001', 'arXiv: Attention variants'),
      t(32, 'https://arxiv.org/abs/2401.00002', 'arXiv: Sparse routing'),
      t(33, 'https://www.youtube.com/watch?v=x', 'Lo-fi mix to focus'),
      t(34, 'https://www.youtube.com/watch?v=y', 'Conference talk: keynote'),
      t(35, 'https://en.wikipedia.org/wiki/Tab_(interface)', 'Tab (interface) - Wikipedia'),
    ] },
  ],
});

const browser = createBrowser(seed());
const server = await startDaemon({ port: PORT });
const link = connect(PORT, browser);
await new Promise((r) => setTimeout(r, 200));

const home = mkdtempSync(join(tmpdir(), 'hgroups-shot-'));
const execFileP = promisify(execFile);
// The daemon and the fake browser live in this process, so the CLI must run asynchronously.
const run = async (args) => {
  try {
    const r = await execFileP(process.execPath, [BIN, ...args], { env: { ...process.env, HGROUPS_PORT: String(PORT), HOME: home, NO_COLOR: '1' } });
    return r.stdout.replace(/\s+$/, '');
  } catch (e) {
    throw new Error(`hgroups ${args.join(' ')} failed: ${e.stderr}`);
  }
};
const quote = (a) => (/[\s"*/|]/.test(a) ? `"${a}"` : a);
const step = async (args) => ({ cmd: `hgroups ${args.map(quote).join(' ')}`, out: await run(args) });

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const SIZE = { w: 1280, h: 800 };

function page({ title, caption, steps }) {
  const lines = steps.reduce((n, s) => n + (s.cmd ? 1.4 : 0) + (s.out ? s.out.split('\n').length : 0) + (s.note ? 1 : 0), 0);
  const widest = Math.max(...steps.flatMap((s) => (s.out ?? '').split('\n').map((l) => l.length)));
  if (lines * 15 * 1.45 > 500 || widest * 9.1 > 1090) throw new Error(`"${title}" does not fit (${lines} lines, ${widest} columns)`);
  const body = steps.map((s) => `${s.cmd ? `<div class="cmd"><span class="ps">$</span> ${esc(s.cmd)}</div>` : ''}${s.out ? `<pre>${esc(s.out)}</pre>` : ''}${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}`).join('');
  return `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;width:${SIZE.w}px;height:${SIZE.h}px;background:linear-gradient(135deg,#232a3d,#12151f);font-family:-apple-system,"Helvetica Neue",Arial,sans-serif;color:#f2f4f8;overflow:hidden}
h1{margin:0;padding:44px 64px 0;font-size:44px;letter-spacing:-.5px}
p.cap{margin:10px 64px 0;font-size:22px;color:#aab3c8}
.term{position:absolute;left:64px;right:64px;top:160px;bottom:48px;background:#0e1118;border-radius:14px;box-shadow:0 24px 60px #0008;overflow:hidden}
.bar{height:38px;background:#1a1f2c;display:flex;align-items:center;padding-left:16px;gap:8px}
.bar i{width:12px;height:12px;border-radius:6px;display:block}
.body{padding:18px 26px;font-family:"SF Mono",Menlo,Consolas,monospace;font-size:15px;line-height:1.45}
.cmd{color:#e8ecf5;margin-top:10px}.ps{color:#3ecf8e}
pre{margin:4px 0 0;font:inherit;color:#b7c0d6;white-space:pre}
.note{color:#ffd166;margin-top:4px}
</style><h1>${esc(title)}</h1><p class="cap">${esc(caption)}</p>
<div class="term"><div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div><div class="body">${body}</div></div>`;
}

function render(name, html, size = SIZE) {
  const f = join(home, `${name}.html`);
  writeFileSync(f, html);
  const r = spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${join(home, 'profile')}`, `--window-size=${size.w},${size.h}`, `--screenshot=${join(OUT, name + '.png')}`, `file://${f}`], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`render ${name} failed: ${r.stderr}`);
}

mkdirSync(OUT, { recursive: true });
try {
  // 1. Everything at a glance (start from a mix of grouped and loose tabs).
  await run(['group', 'create', 'Work', '11', '12', '13', '--color', 'blue']);
  await run(['group', 'create', 'Docs', '16', '17', '--color', 'yellow']);
  await run(['group', 'create', 'Research', '31', '32', '--color', 'purple']);
  render('1-list', page({
    title: 'See every tab and group in your terminal',
    caption: 'A live tree of your windows, groups and tabs, or --json for scripts.',
    steps: [await step(['tabs'])],
  }));

  // 2. Search.
  render('2-search', page({
    title: 'Find any tab instantly',
    caption: 'Search titles and URLs by text, /regex/, domain, group or window.',
    steps: [await step(['tabs', 'search', 'acme']), await step(['tabs', '--domain', 'youtube.com']), await step(['tabs', '--group', 'none', '--window', '1'])],
  }));

  // 3. Organize: preview, then apply.
  const preview = await step(['organize', 'site', '--dry-run']);
  const apply = await step(['organize', 'site']);
  render('3-organize', page({
    title: 'Group tabs by site, automatically',
    caption: 'Preview with --dry-run, then apply. Or sort, or group by your own topic rules.',
    steps: [preview, apply, await step(['groups'])],
  }));

  // 4. Safe closing.
  render('4-safe-close', page({
    title: 'Closing tabs is safe by default',
    caption: 'You see exactly which tabs would close first, and confirm before anything is closed.',
    steps: [
      await step(['tabs', 'close', '--domain', 'youtube.com', '--dry-run']),
      await step(['tabs', 'dedupe', '--dry-run']),
    ],
  }));

  // 5. Setup.
  const status = await step(['status']);
  render('5-setup', page({
    title: 'Set up in a minute: install the CLI, add this extension',
    caption: 'No remote-debugging flag, no browser restart. Works on the tabs you already have open.',
    steps: [
      { cmd: 'make install PREFIX="$HOME/.local"', out: '', note: '1. Install the hgroups command (needs Node.js 20+)' },
      { cmd: '', out: '', note: '2. Install this extension from the Chrome Web Store' },
      { ...status, note: '3. Check the connection' },
    ],
  }));
} finally {
  link.stop();
  server.closeAllConnections();
  server.close();
  rmSync(home, { recursive: true, force: true });
}
process.exit(0);
