// Låtsaskort för proven. Svaren är skrivna efter koden i hemstyrning (web_server.cpp 1.3.1),
// navee-wireless (navee_ws.c, navee_health.c 0.7.0, ap_manager.c) och Esp32Terminal.cpp.
import http from 'node:http';
import { createRequire } from 'node:module';
const { WebSocketServer } = createRequire(import.meta.url)('ws');

const listen = (s, port) => new Promise((ok) => s.listen(port || 0, '127.0.0.1', () => ok(s.address().port)));
const body = (q) => new Promise((ok) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => ok(b)); });

const buffer = (q) => new Promise((ok) => { const a = []; q.on('data', (d) => a.push(d)); q.on('end', () => ok(Buffer.concat(a))); });
export function fakeFirmware({ chip, build, hem, size }) {
  const b = Buffer.alloc(size || 60000, 0x5a);
  b[0] = 0xe9; b.writeUInt16LE(chip, 12); b.writeUInt32LE(0xabcd5432, 32); Buffer.from(build, 'hex').copy(b, 0xb0);
  if (hem) { b.write('HEMSTYRNING-FW-MARK\0', 9000, 'latin1'); b.write('HEMSTYRNING-FW-VER:' + hem + ';\0', 30000, 'latin1'); }
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

export async function hemstyrning(opt = {}) {
  const st = { seq: 0, lines: [], up0: Date.now() - 4000000, calls: {}, sets: [], pin: opt.pin || '', prev: opt.prev || [], reset: opt.reset || 'start',
    devices: [['Växt lampa', true, 38, -70], ['Slinga', false, 0, -81], ['Stjärnan', true, 12, -66]].map((d, i) => ({ id: '0x00124b00000000' + i, name: d[0], room: 'Vardagsrum', on: d[1], online: true, lqi: 90, rssi: d[3], mfr: '_TZ3000', model: 'TS011F', identified: true, short: 'a1b' + i, power: d[2], seen: 4 })) };
  st.log = (m, l) => { st.seq++; st.lines.push(Object.assign({ n: st.seq, t: Math.floor((Date.now() - st.up0) / 1000), e: Math.floor(Date.now() / 1000), m }, l ? { l } : {})); if (st.lines.length > 120) st.lines.shift(); };
  st.restart = (why) => { if (why !== 'omstart') st.prev = st.lines.slice(-24).map((x) => ({ t: x.t, m: x.m, l: x.l })); st.seq = 0; st.lines = []; st.up0 = Date.now(); st.reset = why; st.log('[system] Hemstyrning ' + (st.version || '1.3.1') + ' startar (' + why + ')', why === 'krasch' ? 2 : 0); };
  ['[system] Hemstyrning 1.3.1 startar (start)', '[lagring] LittleFS ok, 20480 av 1048576 byte används', '[zigbee] koordinator igång, kanal 25', '[wifi] uppkopplad 172.20.10.3, signal -61 dBm', '[webb] servern är igång'].forEach((m) => st.log(m));
  const s = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname;
    st.calls[p] = (st.calls[p] || 0) + 1;
    const j = (c, o) => { r.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); r.end(typeof o === 'string' ? o : JSON.stringify(o)); };
    if (p === '/') { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return r.end(opt.page || '<!doctype html><title>Hemstyrning</title><body class="x"><div id="app">Hem</div><script>const rawFetch=window.fetch.bind(window);window.gammal=0;setInterval(function(){gammal++;fetch("/api/devices")},300);window.fetch=function(u,o){return rawFetch(u,o)};(function l(){window.fetch("/api/energy").then(l)})()</script>'); }
    if (p === '/terminal' && opt.terminal) { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return r.end(opt.terminal); }
    if (p === '/api/pin') {
      if (q.method === 'POST' && u.searchParams.get('action') === 'login') return q.headers['x-hem'] !== '1' ? j(403, { error: 'Saknar X-Hem-huvud' }) : u.searchParams.get('pin') === st.pin ? j(200, { token: 'nyckel' }) : j(401, { error: 'Fel PIN' });
      return j(200, { enabled: !!st.pin });
    }
    if (st.pin && q.headers['x-pin'] !== 'nyckel' && p.startsWith('/api/')) return j(423, { error: 'pin' });
    const up = Math.floor((Date.now() - st.up0) / 1000);
    if (st.away) return q.socket.destroy();
    const auth = q.headers.authorization === 'Basic ' + Buffer.from('admin:adminlösen').toString('base64');
    if (p === '/api/auth') return auth ? j(200, { ok: true }) : j(401, { error: 'Fel användarnamn eller lösenord' });
    if (p === '/api/update') {
      const b = await buffer(q);
      if (q.headers['x-hem'] !== '1' || !auth) return j(401, { error: 'Inloggning krävs' });
      const v = /HEMSTYRNING-FW-VER:([\d.]+);/.exec(b.toString('latin1'));
      if (!v || !/name="firmware"; filename="[^"]+\.bin"/.test(b.toString('latin1'))) return j(500, { error: 'Filen är inte Hemstyrning-firmware. Välj hemstyrning.ino.bin' });
      j(200, { ok: true, restarting: true }); st.away = true;
      setTimeout(() => { st.away = false; if (opt.badUpdate) { st.restart('krasch'); return; } st.version = v[1]; st.restart('omstart'); st.pendUntil = Date.now() + 2500; setTimeout(() => st.log('[ota] version bekräftad'), 2500); }, 1500);
      return;
    }
    if (p === '/api/log') {
      if (u.searchParams.has('prev')) return j(200, { why: st.reset, lines: st.prev });
      const since = +(u.searchParams.get('since') || 0);
      return j(200, { lines: st.lines.filter((x) => x.n > since), seq: st.seq });
    }
    if (p === '/api/info') return j(200, { version: st.version || '1.3.1', otherVersion: '1.3.0', pending: Date.now() < (st.pendUntil || 0), pendingLeft: Date.now() < (st.pendUntil || 0) ? 2 : 0, canRollback: true, ip: '172.20.10.3', rssi: -61, reconnects: 1, uptime: up, pin: !!st.pin, time: true, clock: '2026-12-28 21:30:00', wifiUp: true, clockApprox: false, online: st.devices.filter((d) => d.online).length, ota: true, admin: true, reset: st.reset, prevLog: st.prev.length, heap: 121000, heapMin: 88000, flashUsed: 2100000, flashFree: 3145728, fsUsed: 20480, fsTotal: 1048576, zigbee: true, zbChannel: 25, zbError: '', devices: 3, maxDevices: 10, pairSeconds: 120, offlineSeconds: 120, pollSeconds: 20 });
    if (p === '/api/energy') return setTimeout(() => j(200, {}), 60);
    if (p === '/api/devices') return j(200, { devices: st.devices, rooms: ['Vardagsrum'], pairing: { open: false, left: 0, joined: 0 }, zigbee: { ok: true, channel: 25 }, clock: true });
    if (p === '/api/set' && q.method === 'POST') { const d = st.devices.find((x) => x.id === u.searchParams.get('id')); if (!d) return j(404, { error: 'Okänd enhet' }); d.on = u.searchParams.get('on') === '1'; st.sets.push([d.name, d.on]); st.log('[kommando] ' + d.name + ' ' + (d.on ? 'tänd' : 'släckt')); return j(200, { ok: true }); }
    return j(404, { error: 'Finns inte' });
  });
  st.port = await listen(s, opt.port); st.close = () => { s.closeAllConnections(); s.close(); };
  return st;
}

export async function navee(opt = {}) {
  const st = { sent: [], logs: opt.logs || '', mode: opt.mode || 'hw', token: 'tok123', calls: {} };
  const s = http.createServer(async (q, r) => {
    const p = new URL(q.url, 'http://x').pathname; st.calls[p] = (st.calls[p] || 0) + 1;
    const t = (c, b, h) => { r.writeHead(c, h || { 'Content-Type': 'text/plain' }); r.end(b); };
    if (p === '/') return t(200, '<!doctype html><title>' + (st.mode === 'hw' ? 'NAVEE Control' : 'Wireless Research') + '</title><body>gammal sida</body>', { 'Content-Type': 'text/html' });
    if (p === '/report' && st.mode === 'hw') return q.headers['x-navee-token'] === st.token ? t(200, opt.report || '') : t(403, 'This phone is not paired with the board');
    if (p === '/research.pcap' && st.mode !== 'hw') return t(403, 'This phone is not paired with the board');
    if (p === '/api/logs' && st.mode !== 'hw') return t(200, st.logs);
    return t(404, 'Nothing matches the given URI');
  });
  const w = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  w.on('connection', (c) => {
    let ok = false;
    const send = (o) => c.send(JSON.stringify(o));
    send(st.mode === 'hw' ? { t: 'hello', mode: 'hw', board: 'waveshare-esp32-c6-lcd-1.47', fw: '0.7.0 (12)', ssid: 'NAVEE-Control-05FE', trial: false, safe: 0, prev: '0.6.0', caps: ['cmd', 'update', 'switch', 'report'] }
      : { t: 'hello', mode: 'research', board: 'Waveshare ESP32-C6', fw: '0.7.0', ssid: 'NAVEE-Control-05FE', caps: ['switch'] });
    c.on('message', (d) => {
      const m = JSON.parse(d); st.sent.push(m);
      if (m.op === 'auth') { ok = m.token === st.token; send(ok ? { t: 'auth', ok: true } : { t: 'auth', ok: false, reason: 'token' }); }
      if (m.op === 'pair') { ok = m.code === 'ab3def'; send(ok ? { t: 'auth', ok: true, token: st.token } : { t: 'auth', ok: false, reason: 'code' }); }
      if (ok && st.mode === 'hw') { send({ t: 'conn', state: 'idle' }); }
      if (ok && st.mode !== 'hw') send({ t: 'st', stk: 900, low: 41000, wifi: true, ble: false, sweep: '', ch: 1, up: 321, heap: 60000, tot: [10, 2], rate: [1, 0, 0, 0], dis: 0, drop: 3, cap: [0, 0] });
    });
    st.push = (o) => { if (ok) send(o); };
  });
  await new Promise((ok) => (w.address() ? ok() : w.on('listening', ok)));
  st.wsPort = w.address().port; st.port = await listen(s);
  st.close = () => { for (const c of w.clients) c.terminate(); w.close(); s.closeAllConnections(); s.close(); };
  return st;
}

export async function term(page, opt = {}) {
  const st = { boot: 77, t0: Date.now() - 60000, seq: 0, lines: [], pass: opt.pass || '', cmds: [], prev: opt.prev || [], reset: opt.reset || 'POWERON', heap: 210000 };
  st.log = (m, l) => { st.seq++; st.lines.push({ n: st.seq, ms: Date.now() - st.t0, l: l || 0, m }); if (st.lines.length > 100) st.lines.shift(); };
  st.log('[wifi] uppkopplad till Hemma som 192.168.1.42, signal -58 dBm');
  const s = http.createServer(async (q, r) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname;
    const j = (o) => { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    const t = (c, b) => { r.writeHead(c, { 'Content-Type': 'text/plain; charset=utf-8' }); r.end(b); };
    if (p === '/') { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return r.end(page); }
    if (p === '/api/term') return j({ esp32terminal: '1.0.0' });
    if (st.pass && q.headers['x-term-key'] !== st.pass) return t(401, 'Lösenord krävs.');
    if (p === '/api/log') { if (u.searchParams.has('prev')) return j({ lines: st.prev }); const a = +u.searchParams.get('since'); return j({ boot: st.boot, seq: st.seq, ms: Date.now() - st.t0, lost: 0, lines: st.lines.filter((x) => x.n > a) }); }
    if (p === '/api/info') return j({ name: 'Provkort', chip: 'ESP32-C6 v0.1', cores: 1, mhz: 160, flash: 8388608, psram: 0, sketch: 1100000, slot: 3145728, heap: st.heap, heapMin: st.heap - 20000, heapBig: 110000, up: Math.floor((Date.now() - st.t0) / 1000), reset: st.reset, boot: st.boot, prev: st.prev.length, build: st.build || 'aaaa1111', trial: false, core: '3.3.12', idf: 'v5.5.1', temp: 41.2, wifi: { up: true, ssid: 'Hemma', ip: '192.168.1.42', rssi: -58, ch: 6, mac: 'aa:bb:cc:00:11:22' }, tasks: [{ n: 'loopTask', s: 5200 }, { n: 'httpd', s: 250 }] });
    if (p === '/api/cmd') { if (q.headers['x-term'] !== '1') return t(403, 'Saknar X-Term.'); const b = await body(q); st.cmds.push(b); return t(200, b === 'hjälp' ? 'info       läget på kortet\n' : 'Okänt kommando. Skriv hjälp.'); }
    if (p === '/api/update') { const b = await buffer(q); if (q.headers['x-term'] !== '1') return t(403, 'missing X-Term'); st.build = b.subarray(0xb0, 0xb4).toString('hex'); t(200, 'OK'); st.boot++; st.reset = 'SW'; st.t0 = Date.now(); st.seq = 0; st.lines = []; return st.log('[system] igen'); }
    return t(404, 'Nothing matches the given URI');
  });
  st.port = await listen(s); st.close = () => { s.closeAllConnections(); s.close(); };
  return st;
}
