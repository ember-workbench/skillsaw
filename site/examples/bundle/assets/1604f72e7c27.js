// Generated from src/markdown/core.ts by scripts/markdown-core.mjs. Do not edit.
window.SkillsawMarkdown = (() => {
const tagSet = (list) => new Set(list.split(' '));
const BLOCK = tagSet('address article aside blockquote details div dl fieldset figcaption figure footer form header hgroup hr main nav ol p pre section summary table ul h1 h2 h3 h4 h5 h6 #md');
const STRUCTURE = tagSet('dl figure hr ol pre table ul h1 h2 h3 h4 h5 h6 #md');
const SKIP = tagSet('canvas dialog head input link meta noscript option select source style template textarea title track');
const BLOCK_DISPLAY = /^(block|flex|grid|list-item|table|flow-root)$/;
const BOX_DISPLAY = /(^|-)(flex|grid)$/;
const PHRASING = tagSet('a abbr b cite code data del dfn em i img ins kbd mark q s samp small span strong sub sup svg time u var');
const BR = '\u2028';
const FORM_CONTROL = tagSet('input select textarea');
const PSEUDO = tagSet('#before #after');
const OWN_LINE = /^(?:[-*+] |\d+\. |#|```|~~~|\||>)/;
const elements = (n) => n.children.filter((c) => typeof c !== 'string');
function descendants(n) {
return elements(n).flatMap(c => [c, ...descendants(c)]);
}
const classes = (n) => (n.attrs.class ?? '').split(/\s+/).filter(Boolean);
const hasClass = (n, cls) => classes(n).includes(cls);
function textOf(n) {
return typeof n === 'string' ? n : n.children.map(textOf).join('');
}
const isMermaid = (n) => n.tag === 'script' && n.attrs.type === 'text/x-mermaid';
function hiddenOnPage(n) {
if (n.attrs['data-md'] === 'skip' || n.attrs['aria-hidden'] === 'true')
return true;
return n.attrs.hidden !== undefined && !hasClass(n, 'tab-panel');
}
function skipped(n) {
if (SKIP.has(n.tag) || hiddenOnPage(n))
return true;
switch (n.tag) {
case 'script':
return !isMermaid(n);
case 'nav':
return hasClass(n, 'toc');
case 'label':
return descendants(n).some(d => FORM_CONTROL.has(d.tag));
case 'button':
return !descendants(n).some(d => d.tag === 'img');
}
return false;
}
function isBlock(n) {
if (STRUCTURE.has(n.tag) || isMermaid(n))
return true;
const display = n.attrs['#display'];
if (display)
return BLOCK_DISPLAY.test(display);
return BLOCK.has(n.tag);
}
function escapeText(text) {
return text
.replace(/[\\`*]/g, '\\$&')
.replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace('_', '\\_'))
.replace(/<(?=[a-zA-Z/!?])/g, '\\<');
}
function escapeStart(line) {
return line
.replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+*](?=\s|$))/, '$1\\$2')
.replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');
}
const collapse = (text) => text.replace(/[ \t\n\r\f]+/g, ' ');
function fenceFor(text, min) {
const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length));
return '`'.repeat(Math.max(min, longest + 1));
}
function codeSpan(text) {
const body = collapse(text).trim();
if (!body)
return '';
const fence = fenceFor(body, 1);
const pad = body.startsWith('`') || body.endsWith('`') ? ' ' : '';
return `${fence}${pad}${body}${pad}${fence}`;
}
function wrap(mark, text) {
const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : text;
}
const target = (href) => /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
function pseudo(n) {
const text = textOf(n).trim();
if (text.endsWith(':') || !/[\p{L}\p{N}+\-−~·]/u.test(text))
return '';
const shown = /\p{L}/u.test(text) ? `[${escapeText(text)}]` : escapeText(text);
return n.tag === '#before' ? `${shown} ` : ` ${shown}`;
}
function image(n) {
const alt = collapse(n.attrs.alt ?? '')
.trim()
.replace(/[\\[\]]/g, '\\$&');
const src = n.attrs.src ?? '';
if (!src)
return alt ? `[Image: ${alt}]` : '';
if (src.startsWith('data:'))
return `[Image: ${alt || 'no description'}]`;
return `![${alt}](${target(src)})`;
}
const mediaSource = (n) => n.attrs.src || elements(n).find(c => c.tag === 'source')?.attrs.src || '';
function media(n, name) {
const src = mediaSource(n);
const title = collapse(n.attrs.title ?? n.attrs['aria-label'] ?? '').trim();
const label = title ? `${name}: ${escapeText(title)}` : name;
return src && !src.startsWith('data:') ? `[${label}](${target(src)})` : `[${label}]`;
}
function svgText(n) {
const label = collapse(n.attrs['aria-label'] ?? textOf(elements(n).find(c => c.tag === 'title') ?? '')).trim();
return label ? `[Graphic: ${escapeText(label)}]` : '';
}
const gapOf = (n) => (BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '');
function link(n, ctx) {
const href = (n.attrs.href ?? '').trim();
const dead = !href || /^javascript:/i.test(href);
const kept = n.children.filter(c => dead || typeof c === 'string' || !PSEUDO.has(c.tag));
const text = kept
.map(c => inline(c, ctx))
.join(gapOf(n))
.trim();
if (dead)
return text;
return !text || text === escapeText(href) ? `<${href}>` : `[${text}](${target(href)})`;
}
function inlineChildren(n, ctx) {
return n.children.map(c => inline(c, ctx)).join(gapOf(n));
}
function inline(n, ctx) {
if (typeof n === 'string')
return escapeText(collapse(n));
if (skipped(n))
return '';
const text = inlineBody(n, ctx);
return text ? badge(text, n.attrs['#space'] ?? '') : text;
}
function badge(text, space) {
const before = space === 'before' || space === 'both' ? ' ' : '';
const after = space === 'after' || space === 'both' ? ' ' : '';
return before + text + after;
}
const code = (n) => codeSpan(textOf(n));
const INLINE_LEAF = new Map([
['#before', pseudo],
['#after', pseudo],
['#md', textOf],
['br', () => BR],
['wbr', () => ''],
['img', image],
['iframe', n => media(n, 'Embedded page')],
['video', n => media(n, 'Video')],
['audio', n => media(n, 'Audio')],
['svg', svgText],
['code', code],
['kbd', code],
['samp', code],
]);
const MARKS = new Map([
['strong', '**'],
['b', '**'],
['em', '*'],
['i', '*'],
['cite', '*'],
['del', '~~'],
['s', '~~'],
]);
function inlineBody(n, ctx) {
const leaf = INLINE_LEAF.get(n.tag);
if (leaf)
return leaf(n);
if (n.tag === 'a')
return link(n, ctx);
const mark = MARKS.get(n.tag);
const text = inlineChildren(n, ctx);
return mark ? wrap(mark, text) : text;
}
function flat(text) {
return text.split(BR).join(' ').replace(/ {2,}/g, ' ').trim();
}
function paragraph(text) {
return text
.split(BR)
.map(line => escapeStart(line.replace(/ {2,}/g, ' ').trim()))
.filter(Boolean)
.join('  \n');
}
const isBlockChild = (c, inBox) => typeof c !== 'string' && !skipped(c) && isBlock(c) && !(inBox && PHRASING.has(c.tag));
function blocks(n, ctx) {
const out = [];
const gap = gapOf(n);
let run = '';
const flush = () => {
const p = paragraph(run);
if (p)
out.push(p);
run = '';
};
for (const c of n.children) {
if (isBlockChild(c, !!gap)) {
flush();
out.push(...block(c, ctx));
}
else
run += (run && gap) + inline(c, ctx);
}
flush();
return out;
}
function indentAfterFirst(text, pad) {
return text
.split('\n')
.map((line, i) => (i === 0 || line === '' ? line : pad + line))
.join('\n');
}
function item(marker, body) {
if (!body.length)
return marker.trimEnd();
return marker + indentAfterFirst(body.join('\n\n'), ' '.repeat(marker.length));
}
function list(n, ctx) {
const ordered = n.tag === 'ol';
const start = Number.parseInt(n.attrs.start ?? '1', 10);
let k = Number.isFinite(start) ? start : 1;
return elements(n)
.filter(c => !skipped(c) && !PSEUDO.has(c.tag))
.map(c => item(ordered ? `${k++}. ` : '- ', c.tag === 'li' ? blocks(c, ctx) : block(c, ctx)))
.join('\n');
}
function dlParts(n, out = []) {
for (const c of elements(n)) {
if (skipped(c))
continue;
if (c.tag === 'div')
dlParts(c, out);
else if (c.tag === 'dt' || c.tag === 'dd')
out.push(c);
}
return out;
}
function description(term, body) {
const head = term ? `**${term}:**` : '';
const [first = '', ...rest] = body;
const parts = head && OWN_LINE.test(first)
? [head, ...body]
: [[head, first].filter(Boolean).join(' '), ...rest];
return parts[0] ? [item('- ', parts)] : [];
}
function definitions(n, ctx) {
const items = [];
let term = '';
let open = '';
const close = () => {
if (open)
items.push(item('- ', [`**${open}**`]));
open = '';
};
for (const c of dlParts(n)) {
if (c.tag === 'dt') {
close();
open = term = flat(inlineChildren(c, ctx)).replace(/:$/, '');
}
else {
items.push(...description(term, blocks(c, ctx)));
open = '';
}
}
close();
return items.join('\n');
}
function cell(n, ctx) {
return escapeTablePipes(blocks(n, ctx)
.join('\n')
.split('\n')
.map(s => s.trim())
.filter(Boolean)
.join('<br>'));
}
function escapeTablePipes(text) {
return text.replace(/\\+\|?|\|/g, run => run.endsWith('|') && run.length % 2 === 1 ? run.slice(0, -1) + '\\|' : run);
}
function tableRows(n, head = false, out = []) {
for (const c of elements(n)) {
if (c.tag === 'tr')
out.push({ row: c, head });
else if (/^t(head|body|foot)$/.test(c.tag))
tableRows(c, c.tag === 'thead', out);
}
return out;
}
function rowCells(row, ctx) {
const cells = [];
for (const c of elements(row).filter(c => c.tag === 'td' || c.tag === 'th')) {
cells.push(cell(c, ctx));
const span = Number.parseInt(c.attrs.colspan ?? '1', 10);
for (let i = 1; i < span && i < 50; i++)
cells.push('');
}
return cells;
}
function table(n, ctx) {
const rows = [];
for (const { row, head } of tableRows(n))
rows.push({
cells: rowCells(row, ctx),
head: head || elements(row).every(c => c.tag === 'th'),
});
if (!rows.length)
return [];
const width = Math.max(1, ...rows.map(r => r.cells.length));
const line = (cells) => `| ${[...cells, ...Array(width - cells.length).fill('')].join(' | ')} |`;
const [first, ...rest] = rows[0].head ? rows : [{ cells: [], head: true }, ...rows];
const caption = elements(n).find(c => c.tag === 'caption');
const out = [
line(first.cells),
`|${' --- |'.repeat(width)}`,
...rest.map(r => line(r.cells)),
].join('\n');
return caption ? [paragraph(`**${flat(inlineChildren(caption, ctx))}**`), out] : [out];
}
function dedent(text) {
const lines = text.replace(/\r\n?/g, '\n').split('\n');
while (lines.length && !lines[0].trim())
lines.shift();
while (lines.length && !lines.at(-1).trim())
lines.pop();
const indent = Math.min(...lines.filter(l => l.trim()).map(l => /^[ \t]*/.exec(l)[0].length));
return lines.map(l => l.slice(Number.isFinite(indent) ? indent : 0).trimEnd()).join('\n');
}
function fence(lang, code) {
const f = fenceFor(code, 3);
return `${f}${lang}\n${code}\n${f}`;
}
const ADD = '\u0001';
const DEL = '\u0002';
const LINE_MARKS = new Map([
['ins', ADD],
['del', DEL],
]);
const markLines = (text, mark) => text
.split('\n')
.map(l => (l ? mark + l : l))
.join('\n');
function preLines(c, inner, mark) {
const text = mark ? markLines(inner, mark) : inner;
const isLine = BLOCK_DISPLAY.test(c.attrs['#display'] ?? '') && !text.endsWith('\n');
return isLine ? `${text}\n` : text;
}
function diffLine(line) {
const mark = line.includes(ADD) ? '+' : line.includes(DEL) ? '-' : ' ';
return mark + line.replace(/[\u0001\u0002]/g, '');
}
function preText(n) {
let diff = false;
const walk = (c) => {
if (typeof c === 'string')
return c;
if (PSEUDO.has(c.tag) || skipped(c))
return '';
if (c.tag === 'br')
return '\n';
const mark = LINE_MARKS.get(c.tag) ?? '';
if (mark)
diff = true;
return preLines(c, c.children.map(walk).join(''), mark);
};
const raw = n.children.map(walk).join('').replace(/^\n/, '').replace(/\s+$/, '');
return { text: diff ? raw.split('\n').map(diffLine).join('\n') : raw, diff };
}
function codeBlock(n) {
const { text, diff } = preText(n);
if (!text.trim())
return '';
const inner = elements(n).find(c => c.tag === 'code');
const names = `${inner?.attrs.class ?? ''} ${n.attrs.class ?? ''}`;
const lang = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(names)?.[1] ?? '';
return fence(diff ? 'diff' : lang, text);
}
const stateName = (state) => state.charAt(0).toUpperCase() + state.slice(1);
function words(value) {
if (typeof value === 'string')
return value.trim();
if (Array.isArray(value))
return value.filter(v => typeof v === 'string').join(', ');
return '';
}
const isRecord = (v) => typeof v === 'object' && v !== null;
function detailData(fig) {
const script = descendants(fig).find(d => d.tag === 'script' && hasClass(d, 'uml-details'));
if (!script)
return {};
try {
const value = JSON.parse(textOf(script));
return isRecord(value) && !Array.isArray(value) ? value : {};
}
catch {
return {};
}
}
const detailFact = (name, value, write = escapeText) => {
const text = words(value);
return text ? [`${name}: ${write(text)}`] : [];
};
const codePaths = (text) => text.split(', ').map(codeSpan).join(', ');
function detail(key, raw) {
const d = isRecord(raw) ? raw : {};
const title = words(d.title) || key;
const name = `**${escapeText(title)}**${title === key ? '' : ` (\`${key}\`)`}`;
const summary = words(d.summary);
const body = words(d.body)
.split(/\n{2,}/)
.map(p => paragraph(escapeText(p).replace(/\n/g, BR)));
return item('- ', [
summary ? `${name}: ${escapeText(summary)}` : name,
...body.filter(Boolean),
...detailFact('Why', d.why),
...detailFact('Requirements', d.reqs),
...detailFact('Paths', d.paths, codePaths),
]);
}
function details(fig) {
const items = Object.entries(detailData(fig)).map(([key, raw]) => detail(key, raw));
return items.length ? `Elements of the diagram:\n\n${items.join('\n')}` : '';
}
const mermaid = (script) => fence('mermaid', dedent(textOf(script)));
function umlFigure(fig) {
const out = [];
const title = collapse(fig.attrs['data-title'] ?? '').trim();
if (title)
out.push(`**Diagram: ${escapeText(title)}**`);
const sources = descendants(fig).filter(isMermaid);
for (const s of sources) {
if (sources.length > 1)
out.push(`*${stateName(s.attrs['data-state'] || 'current')}:*`);
out.push(mermaid(s));
}
const text = hasClass(fig, 'work-graph') ? '' : details(fig);
if (text)
out.push(text);
return out;
}
const quote = (parts) => {
const text = parts.join('\n\n');
const lines = text.split('\n').map(l => (l ? `> ${l}` : '>'));
return text ? [lines.join('\n')] : [];
};
function titleFirst(parts) {
const title = parts.findIndex(p => p.startsWith('# '));
return title > 0 ? [parts[title], ...parts.filter((_, i) => i !== title)] : parts;
}
const tabKey = (group, tab) => `${group ?? ''}\u0000${tab ?? ''}`;
function tabLabels(n, ctx) {
for (const b of descendants(n).filter(d => d.attrs['data-tab'] !== undefined))
ctx.tabs.set(tabKey(n.attrs['data-group'], b.attrs['data-tab']), flat(inlineChildren(b, ctx)));
}
function headingBlock(n, ctx) {
const text = flat(inlineChildren(n, ctx));
if (!text)
return '';
ctx.level = Number(n.tag.slice(1));
return `${'#'.repeat(ctx.level)} ${text}`;
}
function summary(n, ctx) {
const text = flat(inlineChildren(n, ctx));
return text && paragraph(`**${text}**`);
}
const inlineBlock = (n, ctx) => paragraph(inline(n, ctx));
const ONE_BLOCK = new Map([
...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(h => [h, headingBlock]),
...['a', 'img', 'iframe', 'video', 'audio', 'svg'].map(t => [t, inlineBlock]),
['#md', n => textOf(n).trim()],
['script', mermaid],
['p', (n, ctx) => paragraph(inlineChildren(n, ctx))],
['ul', list],
['ol', list],
['dl', definitions],
['pre', codeBlock],
['hr', () => '---'],
['summary', summary],
]);
function panelHeading(n, ctx) {
const label = ctx.tabs.get(tabKey(n.attrs['data-group'], n.attrs['data-tab']));
return label ? [`${'#'.repeat(Math.min(ctx.level + 1, 6))} ${label}`] : [];
}
function container(n, ctx) {
if (n.tag === 'blockquote')
return quote;
if (n.tag === 'header')
return titleFirst;
if (n.tag !== 'figure' && hasClass(n, 'callout'))
return quote;
if (n.tag === 'figure' || !hasClass(n, 'tab-panel'))
return parts => parts;
const heading = panelHeading(n, ctx);
return parts => [...heading, ...parts];
}
function ownForm(n, ctx) {
if (n.tag === 'figure')
return hasClass(n, 'uml') ? umlFigure(n) : undefined;
if (n.tag === 'blockquote' || n.tag === 'header')
return undefined;
if (hasClass(n, 'tabs')) {
tabLabels(n, ctx);
return [];
}
return undefined;
}
const isTextBlock = (n) => !BLOCK.has(n.tag) &&
!hasClass(n, 'callout') &&
!hasClass(n, 'tab-panel') &&
!elements(n).some(c => !skipped(c) && isBlock(c));
function block(n, ctx) {
if (n.tag === 'table')
return table(n, ctx);
const one = ONE_BLOCK.get(n.tag);
if (one)
return [one(n, ctx)].filter(Boolean);
const own = ownForm(n, ctx);
if (own)
return own;
if (isTextBlock(n))
return [inlineBlock(n, ctx)].filter(Boolean);
const finish = container(n, ctx);
return finish(blocks(n, ctx));
}
function toMarkdown(root) {
const ctx = { level: 1, tabs: new Map() };
const text = (isBlock(root) ? block(root, ctx) : [paragraph(inline(root, ctx))]).join('\n\n');
return `${text.trim()}\n`;
}
return { textOf, escapeText, escapeTablePipes, dedent, toMarkdown };
})();
