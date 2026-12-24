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
function skipped(n) {
if (SKIP.has(n.tag) || n.attrs['data-md'] === 'skip' || n.attrs['aria-hidden'] === 'true')
return true;
if (n.attrs.hidden !== undefined && !hasClass(n, 'tab-panel'))
return true;
if (n.tag === 'script')
return !isMermaid(n);
if (n.tag === 'nav' && hasClass(n, 'toc'))
return true;
if (n.tag === 'label')
return descendants(n).some(d => FORM_CONTROL.has(d.tag));
if (n.tag === 'button')
return !descendants(n).some(d => d.tag === 'img');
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
if (!text || text.endsWith(':') || !/[\p{L}\p{N}+\-−~·]/u.test(text))
return '';
const shown = /\p{L}/u.test(text) ? `[${escapeText(text)}]` : escapeText(text);
return n.tag === '#before' ? `${shown} ` : ` ${shown}`;
}
function image(n) {
const alt = collapse(n.attrs.alt ?? '')
.trim()
.replace(/[[\]]/g, '\\$&');
const src = n.attrs.src ?? '';
if (!src)
return alt ? `[Image: ${alt}]` : '';
if (src.startsWith('data:'))
return `[Image: ${alt || 'no description'}]`;
return `![${alt}](${target(src)})`;
}
function media(n, name) {
const src = n.attrs.src || elements(n).find(c => c.tag === 'source')?.attrs.src || '';
const title = collapse(n.attrs.title ?? n.attrs['aria-label'] ?? '').trim();
const label = title ? `${name}: ${escapeText(title)}` : name;
return src && !src.startsWith('data:') ? `[${label}](${target(src)})` : `[${label}]`;
}
function svgText(n) {
const label = collapse(n.attrs['aria-label'] ?? textOf(elements(n).find(c => c.tag === 'title') ?? '')).trim();
return label ? `[Graphic: ${escapeText(label)}]` : '';
}
function link(n, ctx) {
const href = (n.attrs.href ?? '').trim();
const dead = !href || /^javascript:/i.test(href);
const text = n.children
.filter(c => dead || typeof c === 'string' || !PSEUDO.has(c.tag))
.map(c => inline(c, ctx))
.join(BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '')
.trim();
if (dead)
return text;
if (!text)
return `<${href}>`;
if (text === escapeText(href))
return `<${href}>`;
return `[${text}](${target(href)})`;
}
function inlineChildren(n, ctx) {
const gap = BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '';
return n.children.map(c => inline(c, ctx)).join(gap);
}
function inline(n, ctx) {
if (typeof n === 'string')
return escapeText(collapse(n));
if (skipped(n))
return '';
const text = inlineBody(n, ctx);
const space = n.attrs['#space'] ?? '';
const before = space === 'before' || space === 'both' ? ' ' : '';
const after = space === 'after' || space === 'both' ? ' ' : '';
return text ? before + text + after : text;
}
function inlineBody(n, ctx) {
switch (n.tag) {
case '#before':
case '#after':
return pseudo(n);
case '#md':
return textOf(n);
case 'br':
return BR;
case 'wbr':
return '';
case 'img':
return image(n);
case 'iframe':
return media(n, 'Embedded page');
case 'video':
return media(n, 'Video');
case 'audio':
return media(n, 'Audio');
case 'svg':
return svgText(n);
case 'code':
case 'kbd':
case 'samp':
return codeSpan(textOf(n));
case 'strong':
case 'b':
return wrap('**', inlineChildren(n, ctx));
case 'em':
case 'i':
case 'cite':
return wrap('*', inlineChildren(n, ctx));
case 'del':
case 's':
return wrap('~~', inlineChildren(n, ctx));
case 'a':
return link(n, ctx);
}
return inlineChildren(n, ctx);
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
function blocks(n, ctx) {
const out = [];
const gap = BOX_DISPLAY.test(n.attrs['#display'] ?? '') ? ' ' : '';
let run = '';
const flush = () => {
const p = paragraph(run);
if (p)
out.push(p);
run = '';
};
for (const c of n.children) {
if (typeof c !== 'string' && !skipped(c) && isBlock(c) && !(gap && PHRASING.has(c.tag))) {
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
function definitions(n, ctx) {
const items = [];
let term = '';
let open = false;
const visit = (parent) => {
for (const c of elements(parent)) {
if (skipped(c))
continue;
if (c.tag === 'div')
visit(c);
else if (c.tag === 'dt') {
if (open)
items.push(item('- ', [`**${term}**`]));
term = flat(inlineChildren(c, ctx)).replace(/:$/, '');
open = !!term;
}
else if (c.tag === 'dd') {
const body = blocks(c, ctx);
const head = term ? `**${term}:**` : '';
const parts = head && body[0] && OWN_LINE.test(body[0])
? [head, ...body]
: [[head, body[0] ?? ''].filter(Boolean).join(' '), ...body.slice(1)];
if (parts[0])
items.push(item('- ', parts));
open = false;
}
}
};
visit(n);
if (open)
items.push(item('- ', [`**${term}**`]));
return items.join('\n');
}
function cell(n, ctx) {
return blocks(n, ctx)
.join('\n')
.split('\n')
.map(s => s.trim())
.filter(Boolean)
.join('<br>')
.replace(/\|/g, '\\|');
}
function tableRows(n) {
const rows = [];
const visit = (parent, head) => {
for (const c of elements(parent)) {
if (c.tag === 'tr')
rows.push({ row: c, head });
else if (c.tag === 'thead')
visit(c, true);
else if (c.tag === 'tbody' || c.tag === 'tfoot')
visit(c, false);
}
};
visit(n, false);
return rows;
}
function table(n, ctx) {
const rows = tableRows(n).map(({ row, head }) => {
const cells = [];
for (const c of elements(row).filter(c => c.tag === 'td' || c.tag === 'th')) {
cells.push(cell(c, ctx));
const span = Number.parseInt(c.attrs.colspan ?? '1', 10);
for (let i = 1; i < span && i < 50; i++)
cells.push('');
}
return { cells, head: head || elements(row).every(c => c.tag === 'th') };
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
function preText(n) {
const ADD = '\u0001';
const DEL = '\u0002';
let diff = false;
const walk = (c) => {
if (typeof c === 'string')
return c;
if (PSEUDO.has(c.tag) || skipped(c))
return '';
if (c.tag === 'br')
return '\n';
let text = c.children.map(walk).join('');
if (c.tag === 'ins' || c.tag === 'del') {
diff = true;
const mark = c.tag === 'ins' ? ADD : DEL;
text = text
.split('\n')
.map(l => (l ? mark + l : l))
.join('\n');
}
if (BLOCK_DISPLAY.test(c.attrs['#display'] ?? '') && !text.endsWith('\n'))
text += '\n';
return text;
};
const raw = n.children.map(walk).join('').replace(/^\n/, '').replace(/\s+$/, '');
if (!diff)
return { text: raw, diff };
const lines = raw.split('\n').map(line => {
const mark = line.includes(ADD) ? '+' : line.includes(DEL) ? '-' : ' ';
return mark + line.replace(/[\u0001\u0002]/g, '');
});
return { text: lines.join('\n'), diff };
}
function codeBlock(n) {
const code = elements(n).find(c => c.tag === 'code');
const lang = /(?:^|\s)lang(?:uage)?-(\S+)/.exec(`${code?.attrs.class ?? ''} ${n.attrs.class ?? ''}`)?.[1];
const { text, diff } = preText(n);
return text.trim() ? fence(diff ? 'diff' : (lang ?? ''), text) : '';
}
const stateName = (state) => state.charAt(0).toUpperCase() + state.slice(1);
function words(value) {
if (typeof value === 'string')
return value.trim();
if (Array.isArray(value))
return value.filter(v => typeof v === 'string').join(', ');
return '';
}
function details(fig) {
const script = descendants(fig).find(d => d.tag === 'script' && hasClass(d, 'uml-details'));
if (!script)
return '';
let value;
try {
value = JSON.parse(textOf(script));
}
catch {
return '';
}
if (typeof value !== 'object' || value === null || Array.isArray(value))
return '';
const items = Object.entries(value).map(([key, raw]) => {
const d = (typeof raw === 'object' && raw !== null ? raw : {});
const title = words(d.title);
const name = title && title !== key ? `**${escapeText(title)}** (\`${key}\`)` : `**${escapeText(key)}**`;
const summary = words(d.summary);
const body = words(d.body)
.split(/\n{2,}/)
.map(p => paragraph(escapeText(p).replace(/\n/g, BR)))
.filter(Boolean);
const facts = [
['Why', words(d.why)],
['Requirements', words(d.reqs)],
['Paths', words(d.paths)],
]
.filter(([, v]) => v)
.map(([k, v]) => `${k}: ${k === 'Paths' ? v.split(', ').map(codeSpan).join(', ') : escapeText(v)}`);
return item('- ', [summary ? `${name}: ${escapeText(summary)}` : name, ...body, ...facts]);
});
return items.length ? `Elements of the diagram:\n\n${items.join('\n')}` : '';
}
function umlFigure(fig) {
const out = [];
const title = collapse(fig.attrs['data-title'] ?? '').trim();
if (title)
out.push(`**Diagram: ${escapeText(title)}**`);
const sources = descendants(fig).filter(isMermaid);
for (const s of sources) {
const state = s.attrs['data-state'] || 'current';
if (sources.length > 1)
out.push(`*${stateName(state)}:*`);
out.push(fence('mermaid', dedent(textOf(s))));
}
const text = hasClass(fig, 'work-graph') ? '' : details(fig);
if (text)
out.push(text);
return out;
}
function figure(n, ctx) {
if (hasClass(n, 'uml'))
return umlFigure(n);
return blocks(n, ctx);
}
const quote = (parts) => {
const text = parts.join('\n\n');
return text
? [
text
.split('\n')
.map(l => (l ? `> ${l}` : '>'))
.join('\n'),
]
: [];
};
function tabLabels(n, ctx) {
const group = n.attrs['data-group'] ?? '';
for (const b of descendants(n).filter(d => d.attrs['data-tab'] !== undefined))
ctx.tabs.set(`${group}\u0000${b.attrs['data-tab']}`, flat(inlineChildren(b, ctx)));
}
function block(n, ctx) {
const heading = /^h([1-6])$/.exec(n.tag);
if (heading) {
const text = flat(inlineChildren(n, ctx));
if (!text)
return [];
ctx.level = Number(heading[1]);
return [`${'#'.repeat(ctx.level)} ${text}`];
}
switch (n.tag) {
case '#md':
return [textOf(n).trim()].filter(Boolean);
case 'script':
return [fence('mermaid', dedent(textOf(n)))];
case 'p':
return [paragraph(inlineChildren(n, ctx))].filter(Boolean);
case 'ul':
case 'ol':
return [list(n, ctx)].filter(Boolean);
case 'dl':
return [definitions(n, ctx)].filter(Boolean);
case 'table':
return table(n, ctx);
case 'pre':
return [codeBlock(n)].filter(Boolean);
case 'hr':
return ['---'];
case 'blockquote':
return quote(blocks(n, ctx));
case 'figure':
return figure(n, ctx);
case 'summary': {
const text = flat(inlineChildren(n, ctx));
return text ? [paragraph(`**${text}**`)] : [];
}
case 'header': {
const parts = blocks(n, ctx);
const title = parts.findIndex(p => p.startsWith('# '));
return title > 0 ? [parts[title], ...parts.filter((_, i) => i !== title)] : parts;
}
case 'a':
case 'img':
case 'iframe':
case 'video':
case 'audio':
case 'svg':
return [paragraph(inline(n, ctx))].filter(Boolean);
}
if (hasClass(n, 'tabs')) {
tabLabels(n, ctx);
return [];
}
if (hasClass(n, 'callout'))
return quote(blocks(n, ctx));
if (hasClass(n, 'tab-panel')) {
const label = ctx.tabs.get(`${n.attrs['data-group'] ?? ''}\u0000${n.attrs['data-tab'] ?? ''}`);
const level = Math.min(ctx.level + 1, 6);
const body = blocks(n, ctx);
return label ? [`${'#'.repeat(level)} ${label}`, ...body] : body;
}
if (!BLOCK.has(n.tag) && !elements(n).some(c => !skipped(c) && isBlock(c)))
return [paragraph(inline(n, ctx))].filter(Boolean);
return blocks(n, ctx);
}
function toMarkdown(root) {
const ctx = { level: 1, tabs: new Map() };
const text = (isBlock(root) ? block(root, ctx) : [paragraph(inline(root, ctx))]).join('\n\n');
return `${text.trim()}\n`;
}
return { textOf, escapeText, dedent, toMarkdown };
})();
