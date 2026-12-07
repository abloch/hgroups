import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PORT } from './daemon.js';

const BIN = fileURLToPath(new URL('../bin/hgroups.js', import.meta.url));
const base = () => `http://127.0.0.1:${process.env.HGROUPS_PORT || PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, body) {
  const res = await fetch(base() + path, {
    method: 'POST',
    headers: { 'x-hgroups': '1', 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

export async function daemonStatus() {
  try {
    const res = await fetch(base() + '/status', { headers: { 'x-hgroups': '1' } });
    return await res.json();
  } catch {
    return null;
  }
}

export async function ensureDaemon() {
  if (await daemonStatus()) return;
  spawn(process.execPath, [BIN, 'daemon'], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    if (await daemonStatus()) return;
  }
  throw new Error('could not start the hgroups daemon');
}

export async function stopDaemon() {
  if (!(await daemonStatus())) return false;
  await post('/shutdown');
  return true;
}

const NOT_CONNECTED = 'Chrome extension is not connected. Load the extension (run `hgroups extension`) and keep Chrome open.';

export async function chrome(api, ...args) {
  await ensureDaemon();
  const { status, json } = await post('/call', { api, args });
  if (status === 503) throw new Error(NOT_CONNECTED);
  if (!json.ok) throw new Error(json.error || `daemon error ${status}`);
  return json.value;
}
