// Prints the Stock Selection column catalogue (references/columns.md) from the newest app_vN.jsx, so the reference never drifts
// from the code: every column's key, header, group, format, whether it is in the Standard view, fold group, its definition, and
// (v770) what it means and how to use it, from the page's explainer.
// Run from the repo root:  node .claude/skills/stock-selection-page/scripts/catalog.mjs > .claude/skills/stock-selection-page/references/columns.md
import fs from 'node:fs';
const app = fs.readdirSync('.').filter(f => /^app_v\d+\.jsx$/.test(f)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]).pop();
if (!app) { console.error('run from the repo root (no app_vN.jsx here)'); process.exit(1); }
const src = fs.readFileSync(app, 'utf8');
const cut = (from, to) => { const a = src.indexOf(from); const b = src.indexOf(to, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + from); return src.slice(a, b); };
const code = cut('var SS_COLS=[', 'var SS_BYK=') + cut('var SS_FOLD=[', 'var SS_FOLD_BYK') + cut('var SS_GROUPS=', '\n') + '\n' +
  cut('var SS_STD=', '\n// ') + '; return {SS_COLS, SS_FOLD, SS_GROUPS, SS_STD};';
const { SS_COLS, SS_FOLD, SS_GROUPS, SS_STD } = new Function(code)();
// v770: the page's explainer ("Every column explained"): what each column means and how to use it (SS_XP; its group texts use the
// SS_*_EXPLAIN constants, so those are evaluated first)
const XP = (() => { if (src.indexOf('var SS_XP_INTRO=') < 0) return {};
  const ex = [...src.matchAll(/^var SS_(TR|WD|OE|BT|PO|CPP|CH|RET|AN|EARN|GX|IV|IM)_EXPLAIN=.*$/mg)].map(m => m[0]).join('\n');
  return new Function(ex + '\n' + cut('var SS_XP_INTRO=', 'function ssXpHow(') + '; return SS_XP;')(); })();
const std = new Map(SS_STD.cols.map((c, i) => [typeof c === 'string' ? c : c.k, i + 1])), fold = {};
SS_FOLD.forEach(g => g.ks.forEach(k => { fold[k] = g.id + (g.lead === k ? ' (lead)' : ''); }));
const esc = s => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const out = [];
out.push('# Stock Selection: column catalogue', '',
  `Generated from \`${app}\` by \`scripts/catalog.mjs\` (${SS_COLS.length} columns, ${SS_STD.cols.length} in the Standard view, ` +
  `${SS_FOLD.length} fold groups). Do not edit by hand: change \`SS_COLS\` / \`SS_STD\` / \`SS_FOLD\` in the app and run the script again.`, '',
  '**Std** = position in the built-in Standard view (blank = chooser only). **Fold** = the fold-up group (`SS_FOLD` id; lead = the column left',
  'when the group is folded). **f** = the cell format (`renderCell` switch in `StockSelectionPage`). **dk** = the row key holding the date shown',
  'under the header. Extra keys: `hk`/`lk` high and low keys of a two-line price range, `mk`/`vk` moving average and distance keys, `pk` the price',
  'key of a gamma level, `n` the window length, `hn` the hover name.', '',
  '## Standard view, in order', '', SS_STD.cols.map(c => '`' + (typeof c === 'string' ? c : c.k) + '`').join(' · '), '',
  '## Fold groups', '', '| id | heading | lead | members |', '|---|---|---|---|',
  ...SS_FOLD.map(g => `| ${g.id} | ${esc(g.h)}${g.sh ? ' (' + esc(g.sh) + ')' : ''} | ${g.lead || ''} | ${g.ks.join(', ')} |`), '');
for (const grp of SS_GROUPS) {
  const cs = SS_COLS.filter(c => c.g === grp); if (!cs.length) continue;
  out.push('## ' + grp, '', '| key | header | f | Std | Fold | extra | definition |', '|---|---|---|---|---|---|---|');
  for (const c of cs) {
    const extra = ['dk', 'hk', 'lk', 'nk', 'mk', 'vk', 'n', 'pk', 'hn'].filter(x => c[x] != null).map(x => x + '=' + c[x]).join(' ');
    out.push(`| \`${c.k}\` | ${esc(c.h)} | ${c.f || ''} | ${std.get(c.k) || ''} | ${fold[c.k] || ''} | ${esc(extra)} | ${esc(c.d)} |`);
  }
  out.push('');
  if (Object.keys(XP).length) { out.push('What each means and how to use it (the page’s explainer, `SS_XP`):', '');
    for (const c of cs) { const x = XP[c.k]; out.push(x ? `- \`${c.k}\` **${c.h}**: ${x.m} *Use:* ${x.u}` : `- \`${c.k}\` **${c.h}**: MISSING in SS_XP`); }
    out.push(''); }
}
const orphan = SS_COLS.filter(c => !SS_GROUPS.includes(c.g)); if (orphan.length) console.error('columns outside SS_GROUPS:', orphan.map(c => c.k).join(','));
process.stdout.write(out.join('\n') + '\n');
