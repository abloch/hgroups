// Dumb executor: polls the local hgroups daemon for whitelisted Chrome API calls and runs them.
const BASE = 'http://127.0.0.1:47625';

const ALLOWED = {
  'tabs.query': (a) => chrome.tabs.query(...a),
  'tabs.get': (a) => chrome.tabs.get(...a),
  'tabs.create': (a) => chrome.tabs.create(...a),
  'tabs.update': (a) => chrome.tabs.update(...a),
  'tabs.move': (a) => chrome.tabs.move(...a),
  'tabs.group': (a) => chrome.tabs.group(...a),
  'tabs.ungroup': (a) => chrome.tabs.ungroup(...a),
  'tabs.remove': (a) => chrome.tabs.remove(...a),
  'tabGroups.query': (a) => chrome.tabGroups.query(...a),
  'tabGroups.get': (a) => chrome.tabGroups.get(...a),
  'tabGroups.update': (a) => chrome.tabGroups.update(...a),
  'tabGroups.move': (a) => chrome.tabGroups.move(...a),
  'windows.getAll': (a) => chrome.windows.getAll(...a),
  'windows.update': (a) => chrome.windows.update(...a),
};

async function run(call) {
  let body;
  try {
    const fn = ALLOWED[call.api];
    if (!fn) throw new Error(`api not allowed: ${call.api}`);
    const value = await fn(call.args ?? []);
    body = { id: call.id, ok: true, value: value === undefined ? null : value };
  } catch (e) {
    body = { id: call.id, ok: false, error: String(e?.message ?? e) };
  }
  await fetch(`${BASE}/result`, { method: 'POST', body: JSON.stringify(body) }).catch(() => {});
}

let looping = false;
async function loop() {
  if (looping) return;
  looping = true;
  for (;;) {
    try {
      const r = await fetch(`${BASE}/poll`, { method: 'POST' });
      if (r.status === 200) for (const c of await r.json()) run(c);
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(loop);
chrome.runtime.onStartup.addListener(loop);
chrome.runtime.onInstalled.addListener(loop);
loop();
