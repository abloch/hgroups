import http from 'node:http';

export const PORT = Number(process.env.HGROUPS_PORT) || 47625;
const POLL_MS = 20000;
const CONNECTED_MS = 45000;
const CALL_MS = 15000;

export function startDaemon({ port = PORT } = {}) {
  const queue = []; // calls not yet handed to the extension
  const pending = new Map(); // id -> {resolve, timer}
  let waiter = null; // held /poll response
  let lastPoll = 0;
  let nextId = 1;

  const connected = () => Date.now() - lastPoll < CONNECTED_MS;
  const send = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(obj === undefined ? '' : JSON.stringify(obj));
  };
  const readBody = (req) =>
    new Promise((resolve, reject) => {
      let s = '';
      req.on('data', (d) => (s += d));
      req.on('end', () => {
        try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); }
      });
    });

  function flush() {
    if (waiter && queue.length) {
      const w = waiter;
      waiter = null;
      clearTimeout(w.timer);
      send(w.res, 200, queue.splice(0));
    }
  }

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    const host = req.headers.host;
    const fromExt = typeof origin === 'string' && origin.startsWith('chrome-extension://');
    // Guard against web pages (Origin set) and DNS rebinding (unexpected Host).
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: 'bad host' });
    const url = req.url.split('?')[0];
    const extRoute = url === '/poll' || url === '/result';
    if (extRoute ? !fromExt : origin !== undefined || req.headers['x-hgroups'] !== '1') {
      return send(res, 403, { error: 'forbidden' });
    }
    try {
      if (url === '/poll') {
        lastPoll = Date.now();
        if (waiter) { clearTimeout(waiter.timer); send(waiter.res, 204); waiter = null; }
        req.on('close', () => { if (waiter?.res === res) { clearTimeout(waiter.timer); waiter = null; } });
        waiter = { res, timer: setTimeout(() => { if (waiter?.res === res) waiter = null; lastPoll = Date.now(); send(res, 204); }, POLL_MS) };
        flush();
      } else if (url === '/result') {
        const r = await readBody(req);
        const p = pending.get(r.id);
        if (p) { clearTimeout(p.timer); pending.delete(r.id); p.resolve(r); }
        send(res, 200, {});
      } else if (url === '/call') {
        const { api, args } = await readBody(req);
        if (!connected()) return send(res, 503, { error: 'extension not connected' });
        const id = nextId++;
        const result = new Promise((resolve) => {
          const timer = setTimeout(() => { pending.delete(id); resolve({ ok: false, error: 'timed out waiting for Chrome' }); }, CALL_MS);
          pending.set(id, { resolve, timer });
        });
        queue.push({ id, api, args });
        flush();
        const r = await result;
        send(res, 200, r.ok ? { ok: true, value: r.value } : { ok: false, error: r.error });
      } else if (url === '/status') {
        send(res, 200, { ok: true, connected: connected(), pid: process.pid });
      } else if (url === '/shutdown') {
        send(res, 200, {});
        setTimeout(() => process.exit(0), 50);
      } else send(res, 404, { error: 'not found' });
    } catch (e) {
      send(res, 500, { error: String(e.message ?? e) });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
