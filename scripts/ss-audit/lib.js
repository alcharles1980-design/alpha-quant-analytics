// Shared bits of the Stock Selection audit suite (scripts/ss-audit): the repo root, the live URL, the built page, the newest app
// source, and Playwright (pre-installed in Claude's cloud workspace; else NODE_PATH=/opt/npm-tools/node_modules or a scratch install).
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const URL = 'https://alpha-quant-analytics.alcharles1980.workers.dev/';
const DIST = path.join(ROOT, 'dist', 'index.html');
// build.js picks the highest app_vN.jsx, so the audit reads the same one
const APP = (() => { const f = fs.readdirSync(ROOT).filter(x => /^app_v\d+\.jsx$/.test(x)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  if (!f.length) throw new Error('no app_vN.jsx in ' + ROOT); return path.join(ROOT, f[f.length - 1]); })();
let _pw = null; const pw = () => { if (_pw) return _pw; for (const c of ['playwright', '/opt/npm-tools/node_modules/playwright', path.join(process.env.HOME || '/root', 'pwtest/node_modules/playwright')]) {
  try { return (_pw = require(c)); } catch (e) { /* next */ } }
  throw new Error('playwright not found: run with NODE_PATH=/opt/npm-tools/node_modules, or npm install playwright in a scratch folder'); };
module.exports = { ROOT, URL, DIST, APP, get chromium() { return pw().chromium; } };
