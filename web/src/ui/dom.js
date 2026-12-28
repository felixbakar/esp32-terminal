// Små hjälpare. All text från kortet går via textContent, aldrig som HTML.
export function el(tag, attrs, kids) {
  const n = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach((k) => {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) return;
    if (k === 'text') n.textContent = v;
    else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
    else if (k === 'value') n.value = v;
    else n.setAttribute(k, v === true ? '' : v);
  });
  (Array.isArray(kids) ? kids : kids ? [kids] : []).forEach((c) => { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
  return n;
}
export function empty(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

// navigator.clipboard finns bara på https. Kortets egen sida går över http.
export function copyText(t) {
  const old = () => {
    const a = el('textarea', { readonly: true, style: 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px' });
    a.value = t; document.body.appendChild(a); a.focus(); a.setSelectionRange(0, t.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* visas som misslyckat */ }
    document.body.removeChild(a);
    return ok;
  };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, old);
  return Promise.resolve(old());
}
export function saveText(name, t) {
  const u = URL.createObjectURL(new Blob([t], { type: 'text/plain;charset=utf-8' }));
  const a = el('a', { href: u, download: name });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(u), 10000);
}
