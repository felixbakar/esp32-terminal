// Prov i en riktig webbläsare i mobilstorlek, mot låtsaskorten i kort.mjs.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import http from 'node:http';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hemstyrning, navee, term } from './kort.mjs';
import { bookmarklet } from '../src/bookmark.js';
const pw = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), dist = join(root, 'dist');
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
const over = {};
const site = http.createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname.replace(/^\/esp32-terminal\//, '') || 'index.html', f = join(dist, p);
  if (over[p] !== undefined || existsSync(f)) { r.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'text/plain', 'Access-Control-Allow-Origin': '*' }); r.end(over[p] !== undefined ? over[p] : readFileSync(f)); } else { r.writeHead(404); r.end(); }
});
await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
const SITE = 'http://127.0.0.1:' + site.address().port + '/esp32-terminal/';

const engine = process.env.MOTOR || 'chromium';
const browser = await pw[engine].launch(engine === 'chromium' && existsSync('/opt/pw-browsers/chromium') ? { executablePath: undefined } : {});
let n = 0, bad = 0;
const T = (ok, what) => { n++; if (!ok) { bad++; console.log('FEL: ' + what); } };
async function page(opts) {
  const c = await browser.newContext(Object.assign({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, locale: 'sv-SE' }, opts || {}));
  const p = await c.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  // Den riktiga adressen på GitHub byts mot den lokala kopian.
  await c.route('https://felixbakar.github.io/**', async (r) => { if (p.offline) return r.abort(); const x = await fetch(r.request().url().replace('https://felixbakar.github.io/esp32-terminal/', SITE)); r.fulfill({ status: x.status, headers: { 'content-type': x.headers.get('content-type') || 'text/plain', 'access-control-allow-origin': '*' }, body: Buffer.from(await x.arrayBuffer()) }); });
  return p;
}
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, name + '.png') }); };
const txt = (p, s) => p.locator(s).innerText();
// Eget väntande: bokmärket stänger av den gamla sidans klockor, även dem som webbläsarprovet själv använder.
const waitText = async (p, s, re, ms) => {
  for (const end = Date.now() + (ms || 9000); Date.now() < end; await new Promise((ok) => setTimeout(ok, 80))) {
    if (await p.evaluate(([a, b]) => [].some.call(document.querySelectorAll(a), (e) => new RegExp(b).test(e.innerText)), [s, re.source]).catch(() => false)) return true;
  }
  return false;
};
const wide = (p) => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
const mark = (p) => p.evaluate(decodeURIComponent(bookmarklet('https://felixbakar.github.io/esp32-terminal/').slice(11)));

async function part(name, fn) { const b = bad; try { await fn(); } catch (e) { bad++; console.log('FEL i ' + name + ': ' + e.message.split('\n').slice(0, 4).join(' | ')); } console.log((bad === b ? 'ok   ' : 'FEL  ') + name); }

await part('startsidan', async () => {
  const p = await page(); await p.goto(SITE);
  T(await waitText(p, '.start', /exempelkort/), 'startsidan visas'); T(!(await wide(p)), 'startsidan är för bred');
  await shot(p, '1-start');
  await p.click('text=Förklara loggen'); await p.fill('textarea', 'E (12) app: nvs_open: ESP_ERR_NVS_NO_FREE_PAGES'); await p.click('text=Förklara loggen');
  T(await waitText(p, '.why', /Inställningsminnet är fullt/), 'inklistrad logg förklaras');
  T(/Inställningsminnet/.test(await txt(p, '.sum')), 'sammanfattningen nämner felet');
  await p.click('text=Meny'); await p.click('text=Koppla från'); T(await waitText(p, '.start', /exempelkort/), 'tillbaka till startsidan');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});

await part('exempelkortet', async () => {
  const p = await page(); await p.goto(SITE); await p.click('text=Prova med exempelkort');
  T(await waitText(p, '.log', /Load access fault/, 45000), 'kraschen kommer'); T(await waitText(p, '.log', /startar \(krasch\)/), 'och omstarten');
  await shot(p, '2-exempel');
  await p.click('.keys .k-fel >> visible=true'); await p.click('.p-fel >> text=Kortet läste minne som inte finns');
  T(await waitText(p, '.p-fel', /0x42009a1c/), 'adresserna syns'); T(!(await wide(p)), 'fel-fliken är för bred'); await shot(p, '3-fel');
  await p.click('.keys .k-net >> visible=true'); T(await waitText(p, '.p-net', /Växtlampa[\s\S]*Händelser/), 'anslutningar'); await shot(p, '4-anslutningar');
  await p.click('.keys .k-kort >> visible=true'); T(await waitText(p, '.p-kort', /Ledigt minne[\s\S]*httpd/), 'kortet'); await shot(p, '5-kortet');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});

await part('Hemstyrning med bokmärket', async () => {
  const k = await hemstyrning(), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await p.waitForTimeout(700);
  const g = await p.evaluate(() => window.gammal); await mark(p);
  T(await waitText(p, '.log', /koordinator igång/), 'loggen läses'); T(await waitText(p, '.sum', /alla 3 lampor svarar/), 'sammanfattningen: ' + await txt(p, '.sum').catch(() => '?'));
  await p.waitForTimeout(900); T(await p.evaluate(() => window.gammal) - g <= 1, 'den gamla sidans klocka stoppades');
  T((await p.locator('.top .who').innerText()).startsWith('Hemstyrning'), 'namnet visas');
  k.log('[enhet] Slinga: tappade kontakten (inget svar på 120 s)', 1); k.devices[1].online = false;
  T(await waitText(p, '.sum', /Slinga svarar inte/), 'lampan som inte svarar syns högst upp'); await shot(p, '6-hemstyrning');
  await p.click('.sum'); T(await waitText(p, '.p-net', /Slinga[\s\S]*frånkopplad/), 'raden leder till anslutningar'); await shot(p, '7-hem-anslutningar');
  await p.click('.keys .k-log >> visible=true'); await p.fill('.cmd input', 'släck stjärnan'); await p.keyboard.press('Enter');
  T(await waitText(p, '.log', /Stjärnan släckt/), 'släck fungerar'); T(JSON.stringify(k.sets) === '[["Stjärnan",false]]', 'rätt lampa: ' + JSON.stringify(k.sets));
  await p.fill('.cmd input', 'lampor'); await p.keyboard.press('Enter'); T(await waitText(p, '.log', /Växt lampa: tänd, 38 W/), 'lampor listas');
  k.devices[1].online = true; k.restart('krasch');
  T(await waitText(p, '.log', /Före omstarten \(krasch\)[\s\S]*Efter omstarten/, 15000), 'loggen från före kraschen'); T(await waitText(p, '.sum', /Kortet kraschade/, 12000), 'kraschen högst upp: ' + await txt(p, '.sum'));
  await shot(p, '8-hem-krasch');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('Hemstyrning med PIN', async () => {
  const k = await hemstyrning({ pin: '4711' }), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await mark(p);
  await p.waitForSelector('.ask input'); await shot(p, '9-pin'); await p.fill('.ask input', '1111'); await p.click('text=Fortsätt');
  await p.waitForTimeout(500); await p.waitForSelector('.ask input'); await p.fill('.ask input', '4711'); await p.click('text=Fortsätt');
  T(await waitText(p, '.log', /koordinator igång/), 'loggen efter rätt PIN'); T(await p.evaluate(() => localStorage.getItem('hem.pin')) === 'nyckel', 'nyckeln sparas som på kortets sida');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('bokmärket utan internet, och när kortet försvinner', async () => {
  const k = await hemstyrning(), p = await page(); const u = 'http://127.0.0.1:' + k.port + '/'; const alerts = [];
  p.on('dialog', (d) => { alerts.push(d.message()); d.dismiss(); });
  p.offline = true; await p.goto(u); await mark(p); await p.waitForTimeout(500); T(/behöver internet första gången/.test(alerts[0] || ''), 'säger att det behövs internet');
  p.offline = false; await mark(p); T(await waitText(p, '.log', /koordinator/), 'hämtas');
  p.offline = true; await p.goto(u); await mark(p); T(await waitText(p, '.log', /koordinator/), 'den sparade kopian fungerar utan internet');
  k.close(); T(await waitText(p, '.msg', /svarar inte/, 15000), 'säger att kortet inte svarar'); await shot(p, '10-borta');
  const k2 = await hemstyrning({ port: k.port }); T(await waitText(p, '.top', /ansluten/, 20000), 'ansluter igen av sig själv');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k2.close();
});

const { NAVEE_REPORT } = await import('./rapport.mjs');
const patchWs = (p, port) => p.addInitScript((x) => { const W = window.WebSocket; window.WebSocket = function (u) { return new W(u.replace(/:81\//, ':' + x + '/')); }; }, port);
await part('NAVEE-läget', async () => {
  const k = await navee({ report: NAVEE_REPORT }), p = await page(); await patchWs(p, k.wsPort);
  await p.goto('http://127.0.0.1:' + k.port + '/'); await mark(p);
  await p.waitForSelector('.ask input'); await p.fill('.ask input', 'AB3DEF'); await p.click('text=Fortsätt');
  T(await waitText(p, '.log', /Searching/), 'loggen ur rapporten'); T(await waitText(p, '.sum', /Kortet läste minne som inte finns/), 'kraschen förklaras');
  T(await p.evaluate(() => localStorage.getItem('nc.token.NAVEE-Control-05FE')) === 'tok123', 'parkopplingen sparas som på NAVEE-sidan');
  k.push({ t: 'log', level: 'warn', msg: 'Scooter not found' }); k.push({ t: 'conn', state: 'connected', name: 'NAVEE', addr: '10:a5:62:8b:78:46' });
  T(await waitText(p, '.log', /Scooter not found[\s\S]*scootern: ansluten/), 'händelser direkt'); await shot(p, '11-navee');
  await p.fill('.cmd input', 'unlock'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  T(k.sent.every((m) => m.op === 'pair' || m.op === 'auth'), 'inga scooterkommandon skickas: ' + JSON.stringify(k.sent));
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('GhostESP-läget', async () => {
  const k = await navee({ mode: 'research', logs: 'GhostESP ready\nWiFi AP started\n' }), p = await page(); await patchWs(p, k.wsPort);
  await p.goto('http://127.0.0.1:' + k.port + '/'); await p.evaluate(() => localStorage.setItem('nc.token.NAVEE-Control-05FE', 'tok123')); await mark(p);
  T(await waitText(p, '.log', /WiFi AP started/), 'loggen läses: ' + JSON.stringify(await txt(p, '.log'))); k.logs += 'E (900) sd: mount failed ESP_ERR_NOT_FOUND\nhalv rad';
  T(await waitText(p, '.log', /mount failed/), 'nya rader kommer'); await p.waitForTimeout(1800); k.logs += ' klar\n'; T(await waitText(p, '.log', /halv rad klar/), 'halva rader sätts ihop');
  const t = await txt(p, '.log'); T(t.split('GhostESP ready').length === 2, 'inga dubbletter');
  await p.click('.keys .k-kort >> visible=true'); T(await waitText(p, '.p-kort', /Wi-Fi-lyssning[\s\S]*kanal 1/), 'status'); await shot(p, '12-ghost');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('kort med Esp32Terminal', async () => {
  const k = await term(readFileSync(join(dist, 'kort.html'), 'utf8'), { pass: 'hemligt12' }), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/');
  await p.waitForSelector('.ask input'); await p.fill('.ask input', 'hemligt12'); await p.click('text=Fortsätt');
  T(await waitText(p, '.log', /uppkopplad till Hemma/), 'loggen'); k.log('[wifi] frånkopplad från Hemma, reason 200', 1);
  T(await waitText(p, '.why', /Kortet hörde inte routern/), 'orsaken förklaras i loggen'); k.log('[wifi] uppkopplad till Hemma som 192.168.1.42, signal -70 dBm');
  await p.click('.chips >> text=hjälp'); T(await waitText(p, '.log', /läget på kortet/), 'kommandon');
  k.prev = [{ n: 1, ms: 9, l: 0, m: '[ljus] 312 lux' }]; k.reset = 'PANIC'; k.boot = 78; k.seq = 0; k.lines = []; k.t0 = Date.now(); k.log("[system] förra körningen kraschade: Store access fault vid 0x42001234 | 42005678", 2);
  T(await waitText(p, '.log', /startade om[\s\S]*312 lux[\s\S]*förra körningen/), 'omstart och sparade rader'); T(await waitText(p, '.sum', /Kortet skrev till minne/), 'kraschen högst upp'); await shot(p, '13-egen');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('ny version på GitHub till kortets inbyggda sida', async () => {
  over['version.json'] = '{"version":"1.0.9"}'; over['embed.js'] = readFileSync(join(dist, 'embed.js'), 'utf8').replaceAll('"1.0.0"', '"1.0.9"');
  const k = await term(readFileSync(join(dist, 'kort.html'), 'utf8')), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/');
  T(await waitText(p, '.msg', /ny version av terminalen \(1\.0\.9\)/), 'säger till'); await shot(p, '14-uppdatering'); await p.click('text=Uppdatera'); await p.waitForTimeout(800); await p.waitForSelector('.app > .keys');
  await p.click('.keys .k-kort >> visible=true'); T(await waitText(p, '.p-kort', /ESP32 Terminal 1\.0\.9/), 'den nya körs'); T(await p.locator('.app').count() === 1, 'bara en terminal');
  delete over['version.json']; delete over['embed.js']; T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('mycket text, sökning och skräp i loggen', async () => {
  const p = await page(); await p.goto(SITE); await p.waitForSelector('.start');
  await p.evaluate(() => window.e32tText(Array.from({ length: 30000 }, (_, i) => '[prov] rad ' + i + (i % 1000 === 0 ? ' error' : '')).join('\n') + '\n<img src=x onerror=window.hack=1><script>window.hack=1</script>\n' + 'x'.repeat(3000)));
  T(await waitText(p, '.log', /<img src=x/), 'HTML visas som text'); T(!(await p.evaluate(() => window.hack)), 'HTML körs aldrig'); T(!(await wide(p)), 'långa rader bryts');
  T(await p.evaluate(() => document.querySelectorAll('.l').length) < 1700, 'sidan hålls lätt');
  await p.fill('.tools input', 'rad 29123'); T(await waitText(p, '.log', /rad 29123/), 'sökning'); T(await p.locator('.log .l').count() === 1, 'bara träffen');
  await p.fill('.tools input', ''); await p.click('.tools >> text=Fel'); T(await p.locator('.l').count() > 3, 'felfiltret');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});
await part('stor skärm', async () => {
  const p = await page({ viewport: { width: 1280, height: 800 }, hasTouch: false }); await p.goto(SITE); await p.click('text=Prova med exempelkort'); await waitText(p, '.log', /Slinga/, 15000);
  T(await p.locator('.p-log').isVisible() && await p.locator('.p-fel').isVisible(), 'logg och fel bredvid varandra'); await shot(p, '15-stor'); await p.context().close();
});

await browser.close(); site.close();
console.log((n - bad) + ' av ' + n + ' kontroller godkända (' + engine + ')'); process.exit(bad ? 1 : 0);
