import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decorate, ESSAY_CSS, essayPkg, buildOutputHtml, layoutKey, printSummary } from '../lib/output.ts';

const sample = '<!doctype html><html data-theme="medical"><head><style>a{}</style></head><body></body></html>';
test('non-essay unchanged', () => { for (const t of ['medical', 'classic', 'modern', 'health']) assert.equal(decorate(sample, { theme: t }), sample); });
test('essay css injected once', () => { const h = decorate(sample, { theme: 'essay' }); assert.equal(h.split(ESSAY_CSS).length, 2); assert.ok(h.indexOf(ESSAY_CSS) < h.indexOf('</style>')); });
test('essay css scoped', () => assert.ok(ESSAY_CSS.split('}').filter(r => r.includes('{')).every(r => r.includes('[data-theme=essay]') || r.trim().startsWith('@'))));
test('essay css: serif body, ~1.75 line height, accent', () => {
  assert.ok(ESSAY_CSS.includes('Noto Serif KR'));
  assert.ok(/--lh:1\.7\d?/.test(ESSAY_CSS));
  assert.ok(ESSAY_CSS.includes('--accent:'));
});
test('essayPkg: same object unless essay, css appended for essay', () => {
  const pkg = { css: 'a{}', x: 1 };
  for (const t of ['medical', 'classic', 'modern', 'health']) assert.equal(essayPkg(pkg, t), pkg);
  const e = essayPkg(pkg, 'essay');
  assert.equal(e.css, 'a{}' + ESSAY_CSS); assert.equal(e.x, 1); assert.equal(pkg.css, 'a{}');
});

const body = '<!doctype html><html><head><style>x{}</style></head><body><main class="book memo"><section class="cover"><h1>T</h1></section><article class="chapter"></article></main></body></html>';
const base = { book: { title: 'T', lang: 'ko' as const }, headings: [], bleedMm: 3, padBlank: 0 };
test('print has bleed and crop marks', () => { const h = buildOutputHtml(body, { ...base, mode: 'print' }); assert.ok(h.includes('bleed:3mm')); assert.ok(h.includes('marks:crop')); assert.ok(h.indexOf('fm-title') < h.indexOf('class="cover"')); });
test('ebook has no bleed', () => { const h = buildOutputHtml(body, { ...base, mode: 'ebook', ebookCover: '<section class="ecover"></section>' }); assert.ok(!h.includes('bleed:')); assert.ok(h.indexOf('ecover') < h.indexOf('fm-title')); });
test('pad blanks', () => assert.equal(buildOutputHtml(body, { ...base, mode: 'print', padBlank: 3 }).split('pad-blank').length - 1, 3));
test('layoutKey stable', () => assert.equal(layoutKey({ tpl: '일반', size: 'b5', theme: 'medical', pins: { a: 1, b: 2 }, pkgVersion: 6, bookId: 'x' }), layoutKey({ bookId: 'x', pkgVersion: 6, pins: { b: 2, a: 1 }, theme: 'medical', size: 'b5', tpl: '일반' })));
test('layoutKey changes', () => assert.notEqual(layoutKey({ tpl: '일반', size: 'b5', theme: 'medical', pins: {}, pkgVersion: 6, bookId: 'x' }), layoutKey({ tpl: '일반', size: 'shin', theme: 'medical', pins: {}, pkgVersion: 6, bookId: 'x' })));

test('layoutKey: nested pins order-free, values matter', () => {
  const k = (pins: object) => layoutKey({ tpl: 't', size: 'b5', theme: 'm', pins, pkgVersion: null, bookId: null });
  assert.equal(k({ a: { blk: 3, size: 'fs1' } }), k({ a: { size: 'fs1', blk: 3 } }));
  assert.notEqual(k({ a: { blk: 3 } }), k({ a: { blk: 4 } }));
});
test('output: body untouched, front matter right after <main>, halftitle css, pad at end', () => {
  const h = buildOutputHtml(body, { ...base, mode: 'print', padBlank: 1 });
  assert.ok(h.includes('<main class="book memo"><section class="fm fm-title"'));
  assert.ok(h.includes('<section class="cover"><h1>T</h1></section><article class="chapter"></article>'));
  assert.ok(/\.cover\{[^}]*page:halftitle[^}]*break-before:right[^}]*counter-reset:page 1/.test(h));
  assert.ok(h.includes('@page front') && h.includes('@page halftitle'));
  assert.ok(h.indexOf('pad-blank') > h.indexOf('class="chapter"') && h.indexOf('pad-blank') < h.indexOf('</main>'));
  assert.ok(h.indexOf('x{}') < h.indexOf('@page front'));
});
test('ebook: no marks, no pad blanks even if asked', () => {
  const h = buildOutputHtml(body, { ...base, mode: 'ebook', padBlank: 2 });
  assert.ok(!h.includes('marks:')); assert.ok(!h.includes('pad-blank"'));
});
test('printSummary', () => {
  assert.deepEqual(printSummary({ total: 20, front: 4, pad: 0, bodyPreview: 16 }), { front: 4, body: 16, pad: 0, total: 20, ok: true, text: '앞부분 4쪽 + 본문 16쪽 + 빈 쪽 0쪽 = 총 20쪽' });
  assert.equal(printSummary({ total: 22, front: 4, pad: 1, bodyPreview: 16 }).ok, false);
});
