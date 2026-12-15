import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decorate, ESSAY_CSS, essayPkg } from '../lib/output.ts';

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
