// Slices the Stock Selection page out of the newest app_vN.jsx (from the "// ===== Stock Selection & Opportunities" header comment to the
// end of function StockSelectionPage) and lists every identifier it uses that is defined elsewhere in the app (the shared helpers and
// constants a port must bring along), with the line where each is defined. Optionally writes the block and the helper definitions
// into one file for porting.
//
//   node .claude/skills/stock-selection-page/scripts/extract_page.mjs                 # report only
//   node .claude/skills/stock-selection-page/scripts/extract_page.mjs --out page.jsx  # + the block and its helpers in one file
//
// Run from the repo root after `npm install` (it uses @babel/parser and @babel/traverse, as scripts/preflight.js does).
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.cwd() + '/');
const parser = require('@babel/parser'), traverse = require('@babel/traverse').default;
const app = fs.readdirSync('.').filter(f => /^app_v\d+\.jsx$/.test(f)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]).pop();
if (!app) { console.error('run from the repo root (no app_vN.jsx here)'); process.exit(1); }
const src = fs.readFileSync(app, 'utf8');
const ast = parser.parse(src, { sourceType: 'script', plugins: ['jsx'], errorRecovery: true });
const MARK = '// ===== Stock Selection & Opportunities';
const startPos = src.indexOf(MARK);
if (startPos < 0) { console.error('header comment not found: ' + MARK); process.exit(1); }
// top-level declarations: name -> {start, end, line}
const top = new Map();
for (const st of ast.program.body) {
  const put = (name, node) => { if (!top.has(name)) top.set(name, { start: node.start, end: node.end, line: node.loc.start.line }); };
  if (st.type === 'FunctionDeclaration' && st.id) put(st.id.name, st);
  else if (st.type === 'VariableDeclaration') st.declarations.forEach(d => { if (d.id.type === 'Identifier') put(d.id.name, st); });
}
const page = top.get('StockSelectionPage');
if (!page) { console.error('function StockSelectionPage not found'); process.exit(1); }
const endPos = page.end;
const lineOf = pos => src.slice(0, pos).split('\n').length;
// identifiers referenced inside [a, b) that resolve to a top-level binding declared outside it
const freeTop = (a, b) => {
  const used = new Map();
  traverse(ast, {
    Identifier(p) {
      if (p.node.start < a || p.node.end > b) return;
      if (!p.isReferencedIdentifier()) return;
      const name = p.node.name, bd = p.scope.getBinding(name);
      if (bd && bd.scope.block.type !== 'Program') return;          // a local
      const d = top.get(name);
      if (d && d.start >= a && d.end <= b) return;                  // defined inside the range
      used.set(name, (used.get(name) || 0) + 1);
    },
    JSXIdentifier(p) {
      if (p.node.start < a || p.node.end > b) return;
      const name = p.node.name; if (!/^[A-Z]/.test(name)) return;
      const d = top.get(name); if (d && !(d.start >= a && d.end <= b)) used.set(name, (used.get(name) || 0) + 1);
    }
  });
  return used;
};
const used = freeTop(startPos, endPos);
// the helpers' own dependencies, recursively (etIso needs getETOffset, ...)
const via = new Map(), queue = [...used.keys()].filter(n => top.has(n));
while (queue.length) {
  const n = queue.shift(), d = top.get(n);
  for (const [m, k] of freeTop(d.start, d.end)) if (top.has(m) && !used.has(m) && !(top.get(m).start >= startPos && top.get(m).end <= endPos)) {
    used.set(m, 0); via.set(m, n); queue.push(m);
  }
}
const deps = [...used.keys()].sort();
const app_defined = deps.filter(n => top.has(n)), globals = deps.filter(n => !top.has(n));
console.log(`${app}: block lines ${lineOf(startPos)}-${lineOf(endPos)} (${lineOf(endPos) - lineOf(startPos) + 1} lines)`);
console.log(`defined elsewhere in the app (${app_defined.length}):`);
app_defined.forEach(n => console.log(`  ${n.padEnd(24)} line ${top.get(n).line}  ` + (via.has(n) ? `(needed by ${via.get(n)})` : `(${used.get(n)} uses in the page)`)));
console.log(`browser / React globals (${globals.length}): ${globals.join(', ')}`);
const oi = process.argv.indexOf('--out');
if (oi > 0) {
  const out = process.argv[oi + 1];
  const helpers = app_defined.map(n => top.get(n)).sort((a, b) => a.start - b.start).filter((d, i, a) => i === 0 || d.start !== a[i - 1].start)
    .map(d => src.slice(d.start, d.end)).join('\n');
  fs.writeFileSync(out, `// Extracted from ${app} by .claude/skills/stock-selection-page/scripts/extract_page.mjs\n// ---- shared helpers and constants the page uses ----\n${helpers}\n\n${src.slice(startPos, endPos)}\n`);
  console.log('wrote ' + out);
}
