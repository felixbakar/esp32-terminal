// Jämför felkoderna i web/src/core/codes.js med de riktiga h-filerna från Espressif.
//   node verktyg/kolla-koder.mjs ~/.arduino15/packages/esp32
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ESP_ERR, WIFI_REASON, BLE_REASON } from '../web/src/core/codes.js';

const defs = {}, reasons = {}, ble = {};
let files = 0;
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f), s = statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.h$/.test(f)) {
      const t = readFileSync(p, 'latin1');
      if (!/ESP_ERR_|WIFI_REASON_|BLE_ERR_/.test(t)) continue;
      files++;
      let m;
      const a = /#define\s+(ESP_ERR_\w+)\s+\(?\s*(?:\(esp_err_t\)\s*)?(?:(\w+?)\s*\+\s*)?\(?(0x[0-9a-fA-F]+|\d+)\)?/g;
      while ((m = a.exec(t))) (defs[m[1]] = defs[m[1]] || []).push([m[2], Number(m[3])]);
      const b = /(WIFI_REASON_\w+)\s*(?:WIFI_REASON_DEPRECATED\s*)?=\s*(\d+)/g;
      while ((m = b.exec(t))) (reasons[+m[2]] = reasons[+m[2]] || new Set()).add(m[1].slice(12));
      const c = /BLE_ERR_(\w+)\s*=\s*(0x[0-9a-fA-F]+)/g;
      while ((m = c.exec(t))) (ble[Number(m[2])] = ble[Number(m[2])] || new Set()).add(m[1]);
    }
  }
})(process.argv[2]);

const value = (name, deep = 0) => {
  const out = new Set();
  for (const [base, n] of defs[name] || []) { if (!base) out.add(n); else if (deep < 5) for (const v of value(base, deep + 1)) out.add(v + n); }
  return out;
};
let bad = 0;
for (const [k, v] of Object.entries(ESP_ERR)) { const x = value(v[0]); if (!x.has(+k)) { bad++; console.log(`${v[0]}: listan säger 0x${(+k).toString(16)}, h-filerna ${[...x].map((y) => '0x' + y.toString(16)).join(', ') || 'saknar den'}`); } }
for (const [k, v] of Object.entries(WIFI_REASON)) if (!reasons[k] || !reasons[k].has(v[0])) { bad++; console.log(`Wi-Fi ${k}: listan säger ${v[0]}, h-filerna ${[...(reasons[k] || [])].join(', ') || 'saknar den'}`); }
if (!Object.keys(ble).length) { bad++; console.log('Hittar inga Bluetooth-koder i h-filerna'); }
for (const [k, v] of Object.entries(BLE_REASON)) if (!ble[k] || !ble[k].has(v[0])) { bad++; console.log(`Bluetooth 0x${(+k).toString(16)}: listan säger ${v[0]}, h-filerna ${[...(ble[k] || [])].join(', ') || 'saknar den'}`); }
console.log(`${files} h-filer lästa, ${Object.keys(ESP_ERR).length + Object.keys(WIFI_REASON).length + Object.keys(BLE_REASON).length} koder kontrollerade, ${bad} fel`);
process.exit(bad ? 1 : 0);
