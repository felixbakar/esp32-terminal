// Bygger sidan till dist/ och kortets inbyggda sida till kort/Esp32Terminal/src/page.h.
//   node verktyg/bygg.mjs            bygger allt
//   node verktyg/bygg.mjs --kolla    stoppar om page.h inte stämmer med källkoden
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const esbuild = createRequire(import.meta.url)('esbuild');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'web/src'), pub = join(root, 'web/public'), dist = join(root, 'dist');
const VERSION = /VERSION = '([\d.]+)'/.exec(readFileSync(join(src, 'version.js'), 'utf8'))[1];
const NEWS = [...readFileSync(join(src, 'version.js'), 'utf8').split('NEWS = [')[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
const SITE = /SITE = '([^']+)'/.exec(readFileSync(join(src, 'version.js'), 'utf8'))[1];

// iPad Air 1 stannar på iOS 12, så koden får inte vara nyare än så.
const css = { name: 'css', setup(b) { b.onLoad({ filter: /\.css$/ }, async (a) => ({ contents: (await esbuild.transform(readFileSync(a.path, 'utf8'), { loader: 'css', minify: true, target: ['ios12'] })).code, loader: 'text' })); } };
async function bundle(entry) {
  const r = await esbuild.build({ entryPoints: [join(src, entry)], bundle: true, minify: true, format: 'iife', target: ['ios12', 'chrome70'], supported: { destructuring: true }, charset: 'utf8', write: false, plugins: [css], legalComments: 'none' });
  return r.outputFiles[0].text;
}

const [app, embed] = await Promise.all([bundle('main.js'), bundle('embed.js')]);

const page = `<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Terminal"><meta name="theme-color" content="#090d16"><title>ESP32 Terminal</title><style>body{background:#090d16;color:#f2f5fa}</style></head><body><script>
window.E32T_BUILTIN="${VERSION}";
(function(){var L=window.localStorage,b=E32T_BUILTIN.split("."),v,a,i;try{v=(L.getItem("e32t.ver")||"0.0.0").split(".");a=L.getItem("e32t.app")}catch(e){return}
for(i=0;i<3;i++)if(+v[i]!==+b[i])break;if(!a||i>2||+v[i]<+b[i])return;
try{(0,eval)(a);window.E32T_DONE=1}catch(e){try{L.removeItem("e32t.app");L.removeItem("e32t.ver")}catch(x){}}})();
</script><script>if(!window.E32T_DONE){${embed}}</script></body></html>`;

const header = join(root, 'kort/Esp32Terminal/src/page.h');
if (process.argv.includes('--kolla')) {
  const hex = readFileSync(header, 'utf8').match(/0x[0-9a-f]{2}/g).map((x) => parseInt(x, 16));
  if (gunzipSync(Buffer.from(hex)).toString('utf8') !== page) { console.error('kort/Esp32Terminal/src/page.h är inaktuell. Kör: npm run build'); process.exit(1); }
  console.log('page.h stämmer med källkoden');
}
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(pub, dist, { recursive: true });
for (const f of ['index.html', 'sw.js']) writeFileSync(join(dist, f), readFileSync(join(pub, f), 'utf8').replaceAll('VERSION', VERSION));
writeFileSync(join(dist, 'app.js'), app);
writeFileSync(join(dist, 'embed.js'), embed);
writeFileSync(join(dist, 'kort.html'), page);
writeFileSync(join(dist, 'version.json'), JSON.stringify({ version: VERSION, notes: NEWS }) + '\n');

if (!process.argv.includes('--kolla')) {
  const gz = gzipSync(page, { level: 9 });
  let h = `// Skapad av verktyg/bygg.mjs ur web/src. Ändra inte här.\n// Terminalen ${VERSION}, ${gz.length} byte (gzip).\n#pragma once\n#include <stdint.h>\n#include <stddef.h>\n#define E32T_VERSION "${VERSION}"\nstatic const size_t E32T_PAGE_LEN = ${gz.length};\nstatic const uint8_t E32T_PAGE[] = {\n`;
  for (let i = 0; i < gz.length; i += 24) h += [...gz.subarray(i, i + 24)].map((b) => '0x' + b.toString(16).padStart(2, '0')).join(',') + ',\n';
  writeFileSync(header, h + '};\n');
}
console.log(`ESP32 Terminal ${VERSION}: app.js ${(app.length / 1024).toFixed(1)} kB, embed.js ${(embed.length / 1024).toFixed(1)} kB, på kortet ${(gzipSync(page).length / 1024).toFixed(1)} kB`);
