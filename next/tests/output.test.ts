import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decorate, ESSAY_CSS, essayPkg, themePkg, HEALTH_CSS, HEALTH_FONT_LINK, buildOutputHtml, layoutKey, printSummary, OUTPUT_POST_CSS } from '../lib/output.ts';

const sample = '<!doctype html><html data-theme="medical"><head><style>a{}</style></head><body></body></html>';
test('non-essay unchanged', () => { for (const t of ['medical', 'classic', 'modern']) assert.equal(decorate(sample, { theme: t }), sample); });
test('essay css injected once', () => { const h = decorate(sample, { theme: 'essay' }); assert.equal(h.split(ESSAY_CSS).length, 2); assert.ok(h.indexOf(ESSAY_CSS) < h.indexOf('</style>')); });
test('essay css scoped', () => assert.ok(ESSAY_CSS.split('}').filter(r => r.includes('{')).every(r => r.includes('[data-theme=essay]') || r.trim().startsWith('@'))));
test('essay css: serif body, ~1.75 line height, accent', () => {
  assert.ok(ESSAY_CSS.includes('Noto Serif KR'));
  assert.ok(/--lh:1\.7\d?/.test(ESSAY_CSS));
  assert.ok(ESSAY_CSS.includes('--accent:'));
});
test('essayPkg: same object unless essay, css appended for essay', () => {
  const pkg = { css: 'a{}', x: 1 };
  for (const t of ['medical', 'classic', 'modern']) assert.equal(essayPkg(pkg, t), pkg);
  const e = essayPkg(pkg, 'essay');
  assert.equal(e.css, 'a{}' + ESSAY_CSS); assert.equal(e.x, 1); assert.equal(pkg.css, 'a{}');
});

const body = '<!doctype html><html><head><style>x{}</style></head><body><main class="book memo"><section class="cover"><h1>T</h1></section><article class="chapter"></article></main></body></html>';
const base = { book: { title: 'T', lang: 'ko' as const }, headings: [], sizeMm: { w: 188, h: 257 }, bleedMm: 3, padBlank: 0 };
test('print has bleed and crop marks', () => { const h = buildOutputHtml(body, { ...base, mode: 'print' }); assert.ok(h.includes('bleed:3mm')); assert.ok(h.includes('marks:crop')); assert.ok(h.includes('@page{size:188mm 257mm;bleed:3mm;marks:crop}')); assert.ok(h.indexOf('fm-title') < h.indexOf('class="cover"')); });
test('ebook has no bleed', () => { const h = buildOutputHtml(body, { ...base, mode: 'ebook', ebookCover: '<section class="ecover"></section>' }); assert.ok(!h.includes('bleed:')); assert.ok(h.indexOf('ecover') < h.indexOf('fm-title')); });
test('pad blanks', () => { const h = buildOutputHtml(body, { ...base, mode: 'print', padBlank: 3 }); assert.equal(h.split('<div class="pad-blank">&nbsp;</div>').length - 1, 3); assert.ok(h.includes('.pad-blank{break-before:page}')); });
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
  assert.ok(/\.cover\{[^}]*page:halftitle[^}]*break-before:right/.test(h));
  assert.ok(!h.includes('counter-reset'));

  assert.ok(h.includes('@page front') && h.includes('@page halftitle'));
  assert.ok(h.indexOf('<div class="pad-blank"') > h.indexOf('class="chapter"') && h.indexOf('<div class="pad-blank"') < h.indexOf('</main>'));
  assert.ok(h.indexOf('x{}') < h.indexOf('@page front'));
});
test('ebook: no marks, no pad blanks even if asked', () => {
  const h = buildOutputHtml(body, { ...base, mode: 'ebook', padBlank: 2 });
  assert.ok(!h.includes('marks:')); assert.ok(!h.includes('pad-blank')); assert.ok(!h.includes('size:188mm'));
});
test('missing <main class="book"> throws', () => assert.throws(() => buildOutputHtml('<html><head></head><body></body></html>', { ...base, mode: 'print' }), /not found/));
test('printSummary', () => {
  assert.deepEqual(printSummary({ total: 20, front: 4, pad: 0, bodyPreview: 16, unit: 2 }), { front: 4, body: 16, pad: 0, total: 20, ok: true, unitOk: true, text: '앞부분 4쪽 + 본문 16쪽 + 빈 쪽 0쪽 = 총 20쪽' });
  const bad = printSummary({ total: 21, front: 4, pad: 1, bodyPreview: 16, unit: 2 });
  assert.equal(bad.unitOk, false); assert.ok(bad.text.includes('2쪽 단위가 아닙니다'));
  assert.equal(printSummary({ total: 22, front: 4, pad: 1, bodyPreview: 16 }).ok, false);
});
test('post-render css: page counting rules live outside the output html', () => {
  assert.ok(OUTPUT_POST_CSS.includes('counter-increment:none'));
  assert.ok(OUTPUT_POST_CSS.includes('.pagedjs_margin{visibility:hidden}'));
  for (const mode of ['print', 'ebook'] as const) { const h = buildOutputHtml(body, { ...base, mode, padBlank: 2 }); assert.ok(!h.includes(OUTPUT_POST_CSS)); assert.ok(!h.includes('pagedjs_')); }
});
test('ebook cover: own page ecover with margin 0 and page-height box; print has none; not counted', () => {
  const h = buildOutputHtml(body, { ...base, mode: 'ebook', ebookCover: '<section class="ecover"></section>' });
  assert.ok(h.includes('@page ecover{margin:0;') && h.includes('@page ecover:right{margin:0;') && h.includes('@page ecover:left{margin:0;'));
  assert.ok(h.includes('.book>.ecover{page:ecover;break-after:page}') && h.includes('height:calc(257mm - 2px)'));
  assert.ok(!buildOutputHtml(body, { ...base, mode: 'print' }).includes('@page ecover'));
  assert.ok(OUTPUT_POST_CSS.includes('.pagedjs_ecover_page'));
});

test('essay accent: valid book accent drives --accent, invalid falls back, default unchanged', () => {
  const s = '<style>x{}</style>';
  assert.ok(decorate(s, { theme: 'essay', accent: '#1e5aa8' }).includes('--accent:#1e5aa8;--accent2:#1e5aa8;'));
  assert.ok(!decorate(s, { theme: 'essay', accent: '#1e5aa8' }).includes('#8a5a44'));
  const bad = decorate(s, { theme: 'essay', accent: 'red;}body{x' });
  assert.ok(!bad.includes('body{x') && bad.includes('--accent:#8a5a44;'));
  assert.equal(decorate(s, { theme: 'essay' }), decorate(s, { theme: 'essay', accent: '' }));
  assert.ok(decorate(s, { theme: 'essay' }).includes(ESSAY_CSS));
  for (const t of ['medical', 'classic']) assert.equal(decorate(s, { theme: t, accent: '#1e5aa8' }), s);
  const pkg = { css: 'a{}' };
  assert.equal(essayPkg(pkg, 'classic', '#1e5aa8'), pkg);
  assert.ok(essayPkg(pkg, 'essay', '#1e5aa8').css.includes('--accent:#1e5aa8;'));
});
test('layoutKey: accent only changes key when given', () => {
  const b = { tpl: 'a', size: 's', theme: 'essay', pins: {}, pkgVersion: 1, bookId: 'x' };
  assert.equal(layoutKey(b), layoutKey({ ...b, accent: undefined }));
  assert.notEqual(layoutKey(b), layoutKey({ ...b, accent: '#111' }));
});
test('layoutKey: 도수가 다르면 키가 다르고, 미지정·4도는 예전 키 그대로', () => {
  const base = { tpl: 'a', size: 's', theme: 'essay', pins: {}, pkgVersion: 1, bookId: 'x' };
  assert.equal(layoutKey({ ...base, inks: undefined }), layoutKey(base));
  assert.equal(layoutKey({ ...base, inks: 4 }), layoutKey(base));
  assert.notEqual(layoutKey({ ...base, inks: 1 }), layoutKey(base));
  assert.notEqual(layoutKey({ ...base, inks: 2, spot: '#0f5c6e' }), layoutKey({ ...base, inks: 2, spot: '#123456' }));
});

test('health: css before </style>, font link in head once', () => {
  const h = decorate(sample, { theme: 'health' });
  assert.equal(h.split(HEALTH_CSS).length, 2); assert.equal(h.split(HEALTH_FONT_LINK).length, 2);
  assert.ok(h.indexOf(HEALTH_CSS) < h.indexOf('</style>'));
  assert.ok(h.indexOf(HEALTH_FONT_LINK) < h.indexOf('<style>') && h.indexOf(HEALTH_FONT_LINK) > h.indexOf('<head>'));
});
test('health css: all rules scoped, brain mask, no left bar', () => {
  assert.ok(HEALTH_CSS.split('}').filter(r => r.includes('{')).every(r => r.startsWith('html[data-theme=health]')));
  assert.ok(HEALTH_CSS.includes('mask:url("data:image/svg+xml,'));
  assert.ok(HEALTH_CSS.includes('border-left:0'));
  assert.ok(HEALTH_CSS.includes('--dialog-font:"Gowun Dodum"') && HEALTH_CSS.includes('--lh:1.9'));
});
test('themePkg: health appends css and font_link without mutating; essay same as essayPkg', () => {
  const pkg = { css: 'a{}', font_link: '<link x>', x: 1 };
  const h = themePkg(pkg, 'health');
  assert.equal(h.css, 'a{}' + HEALTH_CSS); assert.equal(h.font_link, '<link x>' + HEALTH_FONT_LINK);
  assert.equal(pkg.css, 'a{}'); assert.equal(pkg.font_link, '<link x>');
  assert.equal(themePkg<{ css: string; font_link?: string }>({ css: 'a{}' }, 'health').font_link, HEALTH_FONT_LINK);
  assert.equal(themePkg(pkg, 'medical'), pkg);
  assert.deepEqual(themePkg(pkg, 'essay'), essayPkg(pkg, 'essay'));
});

test('건강 테마: 부 표제지·뒤 빈 쪽 연한 바탕, 대화 글자색', () => {
  assert.ok(HEALTH_CSS.includes('html[data-theme=health] .pagedjs_page:has(.part-open),html[data-theme=health] .pagedjs_page:has(.part-open)+.pagedjs_page:not(:has(p)):not(:has(h1)):not(:has(h2)):not(:has(h3)):not(:has(figure)):not(:has(li)):not(:has(table)):not(:has(aside)){background:var(--tint-bg)'));
  assert.ok(HEALTH_CSS.includes('print-color-adjust:exact'));
  assert.ok(HEALTH_CSS.includes('--tint-bg:#eef7f1') && HEALTH_CSS.includes('--dialog-ink:#1d5f7a'));
  assert.ok(HEALTH_CSS.includes('html[data-theme=health] .book p.dialog{color:var(--dialog-ink)}'));
});

test('건강 테마: 괄호 안에 쉼표 없음(Paged.js가 선택자를 쉼표로 자름)', () => {
  let depth = 0;
  for (const ch of HEALTH_CSS.replace(/url\("[^"]*"\)/g, '')) {
    if (ch === '(') depth++; else if (ch === ')') depth--; else if (ch === ',' && depth > 0) assert.fail('괄호 안 쉼표');
  }
});
