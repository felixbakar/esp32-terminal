// Prov i en riktig webbläsare i mobilstorlek, mot låtsaskorten i kort.mjs.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import http from 'node:http';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hemstyrning, navee, term, fakeFirmware } from './kort.mjs';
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
let n = 0, bad = 0, last = null;
const T = (ok, what) => { n++; if (!ok) { bad++; console.log('FEL: ' + what); } };
async function page(opts) {
  const c = await browser.newContext(Object.assign({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, locale: 'sv-SE' }, opts || {}));
  const p = last = await c.newPage(); p.errs = [];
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

async function run(name, fn) { const b = bad; try { await fn(); } catch (e) { bad++; if (SHOTS && last) await last.screenshot({ path: join(SHOTS, 'fel.png') }).catch(() => {}); console.log('FEL i ' + name + ': ' + e.message.split('\n').slice(0, 4).join(' | ')); } console.log((bad === b ? 'ok   ' : 'FEL  ') + name); }

const ONLY = process.env.BARA; const part = (name, fn) => (ONLY && !name.includes(ONLY) ? null : run(name, fn));
await part('startsidan', async () => {
  const p = await page(); await p.goto(SITE);
  T(await waitText(p, '.hello', /Välj ett kort längst upp/), 'startsidan visas'); T(!(await wide(p)), 'startsidan är för bred');
  await shot(p, '1-start');
  await p.click('.k-mer'); await p.click('text=Förklara en sparad logg'); await p.fill('textarea', 'E (12) app: nvs_open: ESP_ERR_NVS_NO_FREE_PAGES'); await p.click('text="Förklara"');
  T(await waitText(p, '.why', /Inställningsminnet är fullt/), 'inklistrad logg förklaras');
  T(/Inställningsminnet/.test(await txt(p, '.sum')), 'sammanfattningen nämner felet');
  await p.click('[data-id=hem]'); T(await waitText(p, '.p-hem', /connect hemstyrning.local[\s\S]*Kopiera bokmärkets kod/), 'Hemstyrning går att välja'); T(await p.getAttribute('.p-hem a.btn', 'href') === 'http://hemstyrning.local/', 'rätt adress'); T(await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.p-hem a.btn')); return c.color !== c.backgroundColor; }), 'knappens text syns'); await shot(p, '1b-hemstyrning');
  await p.click('text=Ändra adress'); await p.fill('.field', 'http://172.20.10.3/x'); await p.click('text="Spara"'); T(await waitText(p, '.p-hem', /connect 172\.20\.10\.3/), 'adressen ändras'); T(await waitText(p, '.msg.ok', /Sparat: http:\/\/172\.20\.10\.3/), 'besked om att den är sparad'); await p.click('text=Ändra adress'); await p.waitForTimeout(400); const y = await p.evaluate(() => { const b = document.querySelector('.ask button[type=submit]').getBoundingClientRect(); return b.bottom; }); T(y < 780 * .45, 'Spara ligger ovanför tangentbordet: ' + y); await shot(p, '1c-adress'); await p.click('text=Avbryt');
  await p.reload(); T(await waitText(p, '.p-hem', /connect 172\.20\.10\.3/), 'kortet är valt nästa gång');
  await p.click('[data-id=add]'); await p.fill('[aria-label="Kortets adress"]', '192.168.1.50'); await p.fill('[aria-label=Namn]', 'Växtkort'); await p.click('text="Lägg till" >> nth=-1'); T(await waitText(p, '.boards', /Växtkort/), 'eget kort'); T(await p.getAttribute('.p-hem a.btn', 'href') === 'http://192.168.1.50:8080/', 'eget kort på port 8080');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});

await part('exempelkortet', async () => {
  const p = await page(); await p.goto(SITE); await p.click('[data-id=demo]');
  T(await waitText(p, '[role=log]', /Load access fault/, 45000), 'kraschen kommer'); T(await waitText(p, '[role=log]', /startar \(krasch\)/), 'och omstarten');
  T(await p.locator('.new').isHidden(), 'loggen följer med av sig själv'); await shot(p, '2-exempel'); 
  await p.click('.k-fel'); await p.click('.p-fel >> text=Kortet läste minne som inte finns');
  T(await waitText(p, '.p-fel', /0x42009a1c/), 'adresserna syns'); T(!(await wide(p)), 'fel-fliken är för bred'); await shot(p, '3-fel');
  await p.click('.k-net'); T(await waitText(p, '.p-net', /Slinga[\s\S]*Växtlampa[\s\S]*Händelser/), 'anslutningar'); await shot(p, '4-kontakt');
  await p.click('.k-kort'); T(await waitText(p, '.p-kort', /Ledigt minne[\s\S]*httpd/), 'kortet'); await shot(p, '5-kortet');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});

await part('Hemstyrning med bokmärket', async () => {
  const k = await hemstyrning(), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await p.waitForTimeout(700);
  const g = await p.evaluate(() => window.gammal); await mark(p);
  T(await waitText(p, '[role=log]', /koordinator igång/), 'loggen läses'); T(await waitText(p, '.sum', /Alla 3 lampor svarar/), 'sammanfattningen: ' + await txt(p, '.sum').catch(() => '?'));
  await p.waitForTimeout(900); T(await p.evaluate(() => window.gammal) - g <= 1, 'den gamla sidans klocka stoppades'); const e0 = k.calls['/api/energy']; await p.waitForTimeout(600); T(e0 > 3 && k.calls['/api/energy'] - e0 <= 1, 'den gamla sidan slutar fråga kortet');
  T(/Hemstyrning/.test(await txt(p, '.boards [aria-selected=true]')), 'kortet är markerat överst');
  k.log('[enhet] Slinga: tappade kontakten (inget svar på 120 s)', 1); k.devices[1].online = false;
  T(await waitText(p, '.sum', /Slinga svarar inte/), 'lampan som inte svarar syns högst upp'); await shot(p, '6-hemstyrning');
  T(await waitText(p, '.p-net', /Slinga[\s\S]*Svarar inte sedan/), 'och under Nätverk');
  await p.click('.k-log'); await p.fill('.cmd input', 'släck stjärnan'); await p.keyboard.press('Enter');
  T(await waitText(p, '[role=log]', /Stjärnan släckt/), 'släck fungerar'); T(JSON.stringify(k.sets) === '[["Stjärnan",false]]', 'rätt lampa: ' + JSON.stringify(k.sets));
  await p.fill('.cmd input', 'lampor'); await p.keyboard.press('Enter'); T(await waitText(p, '[role=log]', /Växt lampa: tänd, 38 W/), 'lampor listas');
  k.devices[1].online = true; k.restart('krasch');
  T(await waitText(p, '[role=log]', /Before the restart \(crash\)[\s\S]*After the restart/, 15000), 'loggen från före kraschen'); T(await waitText(p, '.sum', /Kortet kraschade/, 12000), 'kraschen högst upp: ' + await txt(p, '.sum'));
  await shot(p, '8-hem-krasch-logg'); await shot(p, '8-hem-krasch'); await p.click('.sum'); T(await waitText(p, '.p-fel .more', /Läs de sista raderna/), 'trycket leder till förklaringen'); await shot(p, '7-forklaring');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('Hemstyrning på /terminal, utan bokmärke', async () => {
  const k = await hemstyrning({ terminal: `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Hemstyrning Terminal</title></head><body style="background:#000;color:#3dff7c;font-family:monospace">Startar terminalen<script>(function(){var k="e32t.app",d=0,s=null;function r(c){if(d)return;d=1;(0,eval)(c)}try{s=localStorage.getItem(k)}catch(e){}fetch("https://felixbakar.github.io/esp32-terminal/embed.js",{cache:"no-store"}).then(function(x){if(!x.ok)throw 0;return x.text()}).then(function(c){try{localStorage.setItem(k,c)}catch(e){}r(c)}).catch(function(){if(s)r(s);else document.body.textContent="Terminalen kunde inte hämtas. Mobilen behöver internet första gången."});if(s)setTimeout(function(){r(s)},4000)})()</script></body></html>` });
  const p = await page(), u = 'http://127.0.0.1:' + k.port + '/terminal'; await p.goto(u); T(await waitText(p, '[role=log]', /koordinator igång/), 'startar av sig själv'); T(await waitText(p, '.sum', /Allt fungerar/), 'läget');
  p.offline = true; await p.goto(u); T(await waitText(p, '[role=log]', /koordinator igång/), 'fungerar sedan utan internet');
  await p.click('.k-mer'); await p.click('text=Till kortets vanliga sida'); await p.waitForTimeout(500); T(new URL(p.url()).pathname === '/', 'tillbaka till Hemstyrning');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
  const q = await page(); q.offline = true; await q.goto(u); T(await waitText(q, 'body', /behöver internet första gången/), 'säger till utan internet första gången'); await q.context().close(); k.close();
});

await part('Hemstyrning med PIN', async () => {
  const k = await hemstyrning({ pin: '4711' }), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await mark(p);
  await p.waitForSelector('.ask input'); await shot(p, '9-pin'); await p.fill('.ask input', '1111'); await p.click('text=Fortsätt');
  await p.waitForTimeout(500); await p.waitForSelector('.ask input'); await p.fill('.ask input', '4711'); await p.click('text=Fortsätt');
  T(await waitText(p, '[role=log]', /koordinator igång/), 'loggen efter rätt PIN'); T(await p.evaluate(() => localStorage.getItem('hem.pin')) === 'nyckel', 'nyckeln sparas som på kortets sida');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('bokmärket utan internet, och när kortet försvinner', async () => {
  const k = await hemstyrning(), p = await page(); const u = 'http://127.0.0.1:' + k.port + '/'; const alerts = [];
  p.on('dialog', (d) => { alerts.push(d.message()); d.dismiss(); });
  p.offline = true; await p.goto(u); await mark(p); await p.waitForTimeout(500); T(/behöver internet första gången/.test(alerts[0] || ''), 'säger att det behövs internet');
  p.offline = false; await mark(p); T(await waitText(p, '[role=log]', /koordinator/), 'hämtas');
  p.offline = true; await p.goto(u); await mark(p); T(await waitText(p, '[role=log]', /koordinator/), 'den sparade kopian fungerar utan internet');
  k.close(); T(await waitText(p, '.sum', /Ingen kontakt/, 15000), 'säger att kortet inte svarar'); await shot(p, '10-borta');
  const k2 = await hemstyrning({ port: k.port }); T(await waitText(p, '.sum', /Allt fungerar/, 20000), 'ansluter igen av sig själv');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k2.close();
});

const { NAVEE_REPORT } = await import('./rapport.mjs');
const patchWs = (p, port) => p.addInitScript((x) => { const W = window.WebSocket; window.WebSocket = function (u) { return new W(u.replace(/:81\//, ':' + x + '/')); }; }, port);
await part('NAVEE-läget', async () => {
  const k = await navee({ report: NAVEE_REPORT }), p = await page(); await patchWs(p, k.wsPort);
  await p.goto('http://127.0.0.1:' + k.port + '/'); await mark(p);
  await p.waitForSelector('.ask input'); await p.fill('.ask input', 'AB3DEF'); await p.click('text=Fortsätt');
  T(await waitText(p, '[role=log]', /Searching/), 'loggen ur rapporten'); T(await waitText(p, '.sum', /Kortet läste minne som inte finns/), 'kraschen förklaras');
  T(await p.evaluate(() => localStorage.getItem('nc.token.NAVEE-Control-05FE')) === 'tok123', 'parkopplingen sparas som på NAVEE-sidan');
  k.push({ t: 'log', level: 'warn', msg: 'Scooter not found' }); k.push({ t: 'conn', state: 'connected', name: 'NAVEE', addr: '10:a5:62:8b:78:46' });
  T(await waitText(p, '[role=log]', /Scooter not found[\s\S]*scootern: ansluten/), 'händelser direkt'); await shot(p, '11-navee');
  await p.click('.k-log'); await p.fill('.cmd input', 'unlock'); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  T(k.sent.every((m) => m.op === 'pair' || m.op === 'auth'), 'inga scooterkommandon skickas: ' + JSON.stringify(k.sent));
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('GhostESP-läget', async () => {
  const k = await navee({ mode: 'research', logs: 'GhostESP ready\nWiFi AP started\n' }), p = await page(); await patchWs(p, k.wsPort);
  await p.goto('http://127.0.0.1:' + k.port + '/'); await p.evaluate(() => localStorage.setItem('nc.token.NAVEE-Control-05FE', 'tok123')); await mark(p);
  T(await waitText(p, '[role=log]', /WiFi AP started/), 'loggen läses: ' + JSON.stringify(await txt(p, '[role=log]'))); k.logs += 'E (900) sd: mount failed ESP_ERR_NOT_FOUND\nhalv rad';
  T(await waitText(p, '[role=log]', /mount failed/), 'nya rader kommer'); await p.waitForTimeout(1800); k.logs += ' klar\n'; T(await waitText(p, '[role=log]', /halv rad klar/), 'halva rader sätts ihop');
  const t = await txt(p, '[role=log]'); T(t.split('GhostESP ready').length === 2, 'inga dubbletter');
  await p.click('.k-kort'); T(await waitText(p, '.p-kort', /Wi-Fi-lyssning[\s\S]*kanal 1/), 'status'); await shot(p, '12-ghost');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('kort med Esp32Terminal', async () => {
  const k = await term(readFileSync(join(dist, 'kort.html'), 'utf8'), { pass: 'hemligt12' }), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/');
  await p.waitForSelector('.ask input'); await p.fill('.ask input', 'hemligt12'); await p.click('text=Fortsätt');
  T(await waitText(p, '[role=log]', /uppkopplad till Hemma/), 'loggen'); k.log('[wifi] frånkopplad från Hemma, reason 200', 1);
  T(await waitText(p, '.why', /Kortet hörde inte routern/), 'orsaken förklaras i loggen'); k.log('[wifi] uppkopplad till Hemma som 192.168.1.42, signal -70 dBm');
  await p.click('.k-log'); await p.click('.chips >> text=hjälp'); T(await waitText(p, '[role=log]', /läget på kortet/), 'kommandon');
  k.prev = [{ n: 1, ms: 9, l: 0, m: '[ljus] 312 lux' }]; k.reset = 'PANIC'; k.boot = 78; k.seq = 0; k.lines = []; k.t0 = Date.now(); k.log("[system] förra körningen kraschade: Store access fault vid 0x42001234 | 42005678", 2);
  T(await waitText(p, '[role=log]', /Board restarted[\s\S]*312 lux[\s\S]*förra körningen/), 'omstart och sparade rader'); T(await waitText(p, '.sum', /Kortet skrev till minne/), 'kraschen högst upp'); await shot(p, '13-egen');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
const upload = async (p, name, data, choose) => { const [c] = await Promise.all([p.waitForEvent('filechooser'), choose()]); await c.setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) }); };
await part('ladda upp en fil till Hemstyrning', async () => {
  const k = await hemstyrning(), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await mark(p); await waitText(p, '[role=log]', /koordinator/);
  const menu = async () => { await p.click('.k-upp'); };
  await upload(p, 'merged.bin', fakeFirmware({ chip: 13, build: '11111111' }), menu); T(await waitText(p, '[role=log]', /NOT UPLOADED: this is not Hemstyrning firmware/), 'fel fil stoppas innan den skickas'); T(!k.calls['/api/update'], 'inget skickades');
  const good = fakeFirmware({ chip: 13, build: '22222222', hem: '1.3.2', size: 1500000 });
  await upload(p, 'hemstyrning.ino.bin', good, menu); await p.fill('.ask input', 'fel'); await p.click('text=Fortsätt'); T(await waitText(p, '[role=log]', /UPLOAD FAILED: wrong admin password/), 'fel lösenord');
  await upload(p, 'hemstyrning.ino.bin', good, menu); await p.fill('.ask input', 'adminlösen'); await p.click('text=Fortsätt');
  T(await waitText(p, '[role=log]', /UPLOAD OK: 1\.43 MB/, 15000), 'uppladdningen gick bra'); await shot(p, '16-uppladdad');
  T(await waitText(p, '[role=log]', /Board is back[\s\S]*on trial[\s\S]*UPDATE OK: 1\.3\.1 -> 1\.3\.2/, 20000), 'den nya versionen körs: ' + (await txt(p, '[role=log]')).slice(-300)); T(await waitText(p, '.msg.ok', /UPDATE OK/), 'grönt besked'); await p.waitForTimeout(2500); T((await txt(p, '[role=log]')).split('UPDATE OK').length === 2, 'beskedet kommer en gång'); await shot(p, '17-klar');
  T(!(await p.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'e32t.app').map((k) => localStorage[k]).join())).includes('adminl'), 'adminlösenordet sparas inte');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('en ny version som kraschar, och en som kommit från en annan sida', async () => {
  const k = await hemstyrning({ badUpdate: true }), p = await page(), u = 'http://127.0.0.1:' + k.port + '/'; await p.goto(u); await mark(p); await waitText(p, '[role=log]', /koordinator/);
  await upload(p, 'hemstyrning.ino.bin', fakeFirmware({ chip: 13, build: '33333333', hem: '1.4.0' }), async () => { await p.click('.k-upp'); }); await p.fill('.ask input', 'adminlösen'); await p.click('text=Fortsätt');
  T(await waitText(p, '[role=log]', /UPDATE FAILED: the board still runs 1\.3\.1\. The new version crashed/, 20000), 'säger att den gick tillbaka'); await shot(p, '18-misslyckad');
  k.version = '1.3.9'; await p.goto(u); await mark(p); T(await waitText(p, '[role=log]', /Version changed since last time: 1\.3\.1 -> 1\.3\.9/), 'ny version sedan sist');
  T(await p.evaluate(() => [].every.call(document.querySelectorAll('[role=log] > *'), (e) => getComputedStyle(e).position !== 'fixed')), 'rader ligger kvar i loggen'); k.log('[ota] uppdatering misslyckades: Filen är inte Hemstyrning-firmware. Välj hemstyrning.ino.bin', 2); T(await waitText(p, '.msg.bad', /UPLOAD FAILED: this file is not Hemstyrning firmware/), 'uppladdning från kortets egen sida syns');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('ladda upp en fil till Esp32Terminal', async () => {
  const k = await term(readFileSync(join(dist, 'kort.html'), 'utf8')), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/'); await waitText(p, '[role=log]', /Hemma/);
  const kort = async () => { await p.click('.k-upp'); };
  await upload(p, 'a.bin', fakeFirmware({ chip: 9, build: 'bbbb2222' }), kort); T(await waitText(p, '[role=log]', /NOT UPLOADED: the file is for ESP32-S3, but this board is ESP32-C6/), 'fil för fel kort');
  await upload(p, 'a.bin', fakeFirmware({ chip: 13, build: 'bbbb2222' }), kort); T(await waitText(p, '[role=log]', /UPDATE OK: aaaa1111 -> bbbb2222/, 15000), 'rätt bygge körs');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});
await part('ny version på GitHub till kortets inbyggda sida', async () => {
  over['version.json'] = '{"version":"1.9.9","notes":["Något nytt"]}'; over['embed.js'] = readFileSync(join(dist, 'embed.js'), 'utf8').replaceAll(JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8')).version, '1.9.9');
  const k = await term(readFileSync(join(dist, 'kort.html'), 'utf8')), p = await page(); await p.goto('http://127.0.0.1:' + k.port + '/');
  T(await waitText(p, '.popbox', /Ny version finns[\s\S]*1\.9\.9[\s\S]*Något nytt/), 'rutan kommer upp'); await shot(p, '14-uppdatering'); await p.click('text="Uppdatera"'); await p.waitForTimeout(800); await p.waitForSelector('.keys');
  await p.click('.k-kort'); T(await waitText(p, '.p-kort', /ESP32 Terminal 1\.9\.9/), 'den nya körs'); T(await p.locator('.app').count() === 1, 'bara en terminal');
  const h = await hemstyrning(), q = await page(); await q.goto('http://127.0.0.1:' + h.port + '/'); over['embed.js'] = undefined; await mark(q); T(await waitText(q, '.popbox', /Ny version finns/), 'rutan på Hemstyrning');
  over['embed.js'] = readFileSync(join(dist, 'embed.js'), 'utf8').replaceAll(JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8')).version, '1.9.9'); await q.evaluate(() => { window.gamla = document.querySelector('.app'); }); await q.click('text="Uppdatera"'); for (let i = 0; i < 80 && await q.evaluate(() => document.contains(window.gamla)); i++) await new Promise((ok) => setTimeout(ok, 100)); T(await waitText(q, '[role=log]', /koordinator/), 'terminalen startar igen direkt'); await q.click('.k-kort'); T(await waitText(q, '.p-kort', /ESP32 Terminal 1\.9\.9/), 'med den nya versionen'); T(!(await q.locator('.pop').count()), 'rutan är borta'); T(!q.errs.length, q.errs.join('; ')); await q.context().close(); h.close();
  const s = await page(); await s.goto(SITE); T(await waitText(s, '.popbox', /Ny version finns/), 'rutan på startsidan'); await shot(s, '19-popup'); await s.click('text=Senare'); T(!(await s.locator('.pop').count()), 'Senare stänger rutan'); await s.context().close();
  delete over['version.json']; delete over['embed.js']; T(!p.errs.length, p.errs.join('; ')); await p.context().close(); k.close();
});

await part('mycket text, sökning och skräp i loggen', async () => {
  const p = await page(); await p.goto(SITE); await p.waitForSelector('.hello');
  await p.evaluate(() => window.e32tText(Array.from({ length: 30000 }, (_, i) => '[prov] rad ' + i + (i % 1000 === 0 ? ' error' : '')).join('\n') + '\n<img src=x onerror=window.hack=1><script>window.hack=1</script>\n' + 'x'.repeat(3000)));
  T(await waitText(p, '[role=log]', /<img src=x/), 'HTML visas som text'); T(!(await p.evaluate(() => window.hack)), 'HTML körs aldrig'); T(!(await wide(p)), 'långa rader bryts');
  T(await p.evaluate(() => document.querySelectorAll('.l').length) < 1700, 'sidan hålls lätt');
  await p.click('.k-log'); await p.click('.k-sok'); await p.fill('.find input', 'rad 29123'); T(await waitText(p, '[role=log]', /rad 29123/), 'sökning'); T(await p.locator('[role=log] .l').count() === 1, 'bara träffen');
  await p.fill('.find input', ''); await p.click('.find >> text=Fel'); T(await p.locator('.l').count() > 3, 'felfiltret');
  T(!p.errs.length, p.errs.join('; ')); await p.context().close();
});
await part('stor skärm', async () => {
  const p = await page({ viewport: { width: 1280, height: 800 }, hasTouch: false }); await p.goto(SITE); await p.click('[data-id=demo]'); await waitText(p, '[role=log]', /Slinga/, 15000);
  T(!(await wide(p)), 'stor skärm'); await shot(p, '15-stor'); await p.context().close();
});

await browser.close(); site.close();
console.log((n - bad) + ' av ' + n + ' kontroller godkända (' + engine + ')'); process.exit(bad ? 1 : 0);
