// Bokmärket hämtar terminalen från GitHub Pages och öppnar den på kortets egen sida.
// Den senaste kopian sparas per kort, så att det fungerar även utan internet.
export function bookmarklet(site) {
  return 'javascript:' + encodeURI("(function(){var k='e32t.app',d=0,s=null;function r(c){if(d)return;d=1;(0,eval)(c)}try{s=localStorage.getItem(k)}catch(e){}" +
    "fetch('" + site + "embed.js',{cache:'no-store'}).then(function(x){if(!x.ok)throw 0;return x.text()}).then(function(c){try{localStorage.setItem(k,c)}catch(e){}r(c)})" +
    ".catch(function(){if(s)r(s);else alert('Terminalen kunde inte h\u00e4mtas. Telefonen beh\u00f6ver internet f\u00f6rsta g\u00e5ngen.')});if(s)setTimeout(function(){r(s)},4000)})()");
}
