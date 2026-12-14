const babel = require('@babel/core');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const files = fs.readdirSync(__dirname).filter(f => f.match(/^app_v\d+\.jsx$/));
if (!files.length) { console.error('No app_v*.jsx found!'); process.exit(1); }
files.sort((a, b) => parseInt(b.match(/\d+/)[0]) - parseInt(a.match(/\d+/)[0]));
const srcFile = files[0];
console.log('Compiling:', srcFile);

const jsx = fs.readFileSync(path.join(__dirname, srcFile), 'utf8');
const result = babel.transformSync(jsx, { presets: ['@babel/preset-react'] });
try { new Function(result.code); } catch (e) { console.error('SYNTAX ERROR:', e.message); process.exit(1); }

// Injected build timestamp, in real market time. Previously this subtracted a hardcoded
// 5 hours and labelled the result "EST", so from March to November the banner was an hour
// behind AND mislabelled (EDT is UTC-4). Same hardcoded-offset class already swept out of
// the app itself — see CLAUDE.md §5.3. Intl resolves the offset and the abbreviation.
const now = new Date();
const tsParts = {};
new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short'
}).formatToParts(now).forEach(p => { tsParts[p.type] = p.value; });
const buildTS = `${tsParts.month} ${tsParts.day}, ${tsParts.year} ` +
  `${tsParts.hour}:${tsParts.minute} ${tsParts.dayPeriod} ${tsParts.timeZoneName}`;
// v756: the app is a separate file named by its content, dist/assets/app.<hash>.js, served with a one-year immutable cache (dist/_headers):
// a reopen downloads only the page below (a few KB) unless the app changed. Before, every open downloaded the whole 3.7 MB page (870 KB
// with brotli): Cloudflare serves HTML with no ETag, so the browser could not even revalidate it. The build banner stays in the page,
// so the hash depends on the code alone; dist/version.json lets an open page see that a newer version is live (the app shows
// "Newer version: tap to update").
const appJs = '/* Alpha Quant Analytics, ' + srcFile + ' */\nwindow.__aqaMain=function(){\n' + result.code + '\n};\n';
try { new Function(appJs); } catch (e) { console.error('SYNTAX ERROR (wrapped app):', e.message); process.exit(1); }
const hash = crypto.createHash('sha256').update(appJs).digest('hex').slice(0, 12);
const appName = 'app.' + hash + '.js';
const banner = 'var BUILD_TS="v792 | Built: ' + buildTS + '";var AQA_BUILD="' + hash + '";';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0,minimum-scale=0.25,maximum-scale=5.0">
<meta name="apple-mobile-web-app-capable" content="yes">
<title>Alpha Quant Analytics</title>
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{transition:background 0.3s}#root{overflow-x:hidden}
input[type="date"]::-webkit-calendar-picker-indicator{filter:invert(0.5)}
input:focus{border-color:#1e3050 !important}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.3}}
button{-webkit-tap-highlight-color:rgba(255,255,255,0.2);touch-action:manipulation;transition:transform 0.1s,opacity 0.1s;}
button:active{transform:scale(0.93)!important;opacity:0.6!important;}
::-webkit-scrollbar{width:4px;height:4px}::-webkit-scrollbar-track{background:#0c1219}
::-webkit-scrollbar-thumb{background:#1a2236;border-radius:4px}
@media(min-width:700px){body{padding:0 20px}}
</style>
<script crossorigin src="https://cdn.jsdelivr.net/npm/react@18.2.0/umd/react.production.min.js"></script>
<script crossorigin src="https://cdn.jsdelivr.net/npm/react-dom@18.2.0/umd/react-dom.production.min.js"></script>
<!-- Recharts' UMD build reads a GLOBAL PropTypes and does not bundle it. Without this tag it
     throws "Cannot read properties of undefined (reading 'oneOfType')" while evaluating, leaving
     window.Recharts undefined and every chart dead. Note the path: prop-types ships at the package
     ROOT, not under /umd/ like react does. Static tag in <head> so it is guaranteed to have run
     before the body script appends Recharts. -->
<script crossorigin src="https://cdn.jsdelivr.net/npm/prop-types@15.8.1/prop-types.min.js"></script>
</head>
<body>
<script>
// v768: the old <body ontouchstart=""> (an iOS trick for :active styles) was a BLOCKING touch handler over the whole page: every
// touch scroll had to wait for the main thread to answer it first, so scrolling stalled whenever the page was busy (Stock Selection
// re-draws ~300 rows every 30 s). A passive listener keeps :active working on iOS and never holds a scroll.
document.addEventListener('touchstart',function(){},{passive:true});
</script>
<div id="root"></div>
<script>
// The fallback below used to hang off onerror ALONE, which only fires when the script fails to
// DOWNLOAD. Recharts' real failure mode was the opposite: it downloaded fine (200), threw while
// evaluating, and onload fired anyway -- so the fallback never ran and the app booted chartless
// with only a console error. Check whether the global actually MATERIALISED, not merely that the
// request succeeded. Same class as verifying delivered == expected after a fetch.
${banner}
var rechartsReady=function(){return typeof Recharts!=="undefined"&&Recharts&&Recharts.AreaChart;};
var aqaRec=false,aqaApp=false,aqaRan=false;
function aqaFail(t){var r=document.getElementById("root");r.style.cssText="color:#ff5c3a;padding:20px;font-family:monospace";r.textContent=t;}
// the app starts once both Recharts (or its fallback, or neither) and the app file have loaded
function go(){if(aqaRan||!aqaRec||!aqaApp)return;aqaRan=true;try{window.__aqaMain();}catch(e){aqaFail("Error: "+e.message);}}
var rs=document.createElement("script");rs.src="https://cdn.jsdelivr.net/npm/recharts@2.12.7/umd/Recharts.js";rs.crossOrigin="anonymous";
rs.onload=function(){if(rechartsReady()){aqaRec=true;go();return;}loadFallback();};
rs.onerror=function(){loadFallback();};
function loadFallback(){var s2=document.createElement("script");s2.src="https://unpkg.com/recharts@2.7.3/umd/Recharts.js";s2.crossOrigin="anonymous";s2.onload=function(){aqaRec=true;go();};s2.onerror=function(){aqaRec=true;go();};document.head.appendChild(s2);}
// v788: prop-types (the <head> tag) sometimes fails to download from jsdelivr; then both Recharts copies throw while
// evaluating and the app boots with no charts. If PropTypes is missing, load it from unpkg first; if that fails too, go on.
function aqaRecharts(){document.head.appendChild(rs);}
if(typeof PropTypes!=="undefined")aqaRecharts();
else{var pt=document.createElement("script");pt.src="https://unpkg.com/prop-types@15.8.1/prop-types.min.js";pt.crossOrigin="anonymous";
  pt.onload=aqaRecharts;pt.onerror=aqaRecharts;document.head.appendChild(pt);}
// the app file, tried once more 1.5 s after a failed load
function aqaLoad(n){var s=document.createElement("script");s.src="/assets/${appName}"+(n?"?r="+n:"");
  s.onload=function(){if(typeof window.__aqaMain==="function"){aqaApp=true;go();}else if(!n)aqaLoad(1);else aqaFail("The app did not start. Reload the page.");};
  s.onerror=function(){if(!n)setTimeout(function(){aqaLoad(1);},1500);else aqaFail("The app could not be loaded (no answer from the server). Reload the page.");};
  document.head.appendChild(s);}
aqaLoad(0);
</script>
</body>
</html>`;

const distDir = path.join(__dirname, 'dist'), assetDir = path.join(distDir, 'assets');
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir);
if (!fs.existsSync(assetDir)) fs.mkdirSync(assetDir);
// only this build's app file: an old one left behind would be deployed too (a page cached before the deploy asks for its own hash; a
// browser that kept it has it already, and one that did not reloads the new page)
fs.readdirSync(assetDir).filter(f => /^app\.[0-9a-f]+\.js$/.test(f) && f !== appName).forEach(f => fs.unlinkSync(path.join(assetDir, f)));
fs.writeFileSync(path.join(assetDir, appName), appJs);
fs.writeFileSync(path.join(distDir, 'index.html'), html);
fs.writeFileSync(path.join(distDir, 'version.json'), JSON.stringify({ v: srcFile.match(/\d+/)[0], h: hash, built: buildTS }) + '\n');
fs.writeFileSync(path.join(distDir, '_headers'), [
  '/assets/*', '  Cache-Control: public, max-age=31536000, immutable', '',
  '/version.json', '  Cache-Control: no-store', '',
  '/', '  Cache-Control: no-cache', '',
  '/index.html', '  Cache-Control: no-cache', ''].join('\n'));
console.log('Build complete:', srcFile, '→ dist/index.html (' + html.length + ' bytes) + dist/assets/' + appName + ' (' + appJs.length + ' bytes)');
