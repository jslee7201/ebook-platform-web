import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCoverHtml, ebookCoverHtml } from '../lib/cover.ts';
import { coverGeometry } from '../lib/pod.ts';

const g = coverGeometry({ w: 152, h: 225 }, 10, 3);
test('page size', () => assert.ok(buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('size:320mm 231mm')));
test('spine text present when wide', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, g, ''); assert.equal(r.spineText, true); assert.ok(r.html.includes('vertical-rl')); });
test('no spine text under 6mm', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, coverGeometry({ w: 152, h: 225 }, 5.9, 3), ''); assert.equal(r.spineText, false); assert.ok(!r.html.includes('vertical-rl')); });
test('escapes', () => { const h = buildCoverHtml({ title: '<b>&', back_text: '"x"', lang: 'en' }, g, '').html; assert.ok(h.includes('&lt;b&gt;&amp;')); assert.ok(h.includes('&quot;x&quot;')); });
test('isbn on back only when given', () => { assert.ok(buildCoverHtml({ title: 'T', lang: 'ko', isbn: '9780306406157' }, g, '').html.includes('9780306406157')); assert.ok(!buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('ISBN')); });

// 추가: 배치·그림·색·e-book 앞표지
test('panels placed at geometry x, margin 0, font link kept', () => {
  const h = buildCoverHtml({ title: 'T', lang: 'ko' }, g, '<link rel="stylesheet" href="f.css">').html;
  assert.ok(h.includes('@page{size:320mm 231mm;margin:0}'));
  assert.ok(h.includes('left:0mm;width:155mm') && h.includes('left:155mm;width:10mm') && h.includes('left:165mm;width:155mm'));
  assert.ok(h.includes('<link rel="stylesheet" href="f.css">'));
  assert.ok(!h.includes('bleed:'));
});
test('front image fills the front panel; otherwise accent colour', () => {
  const withImg = buildCoverHtml({ title: 'T', lang: 'ko', imageUrl: 'https://x/a.jpg?t=1&u=2' }, g, '').html;
  assert.ok(withImg.includes('src="https://x/a.jpg?t=1&amp;u=2"'));
  const plain = buildCoverHtml({ title: 'T', lang: 'ko', accent: '#123456' }, g, '').html;
  assert.ok(plain.includes('#123456') && !plain.includes('<img'));
  assert.ok(buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('#8a5a44'));
  assert.ok(!buildCoverHtml({ title: 'T', lang: 'ko', accent: 'red;}body{x' }, g, '').html.includes('body{x'));
});
test('spine/front carry subtitle, author, imprint (escaped)', () => {
  const h = buildCoverHtml({ title: 'T', subtitle: 'S<', author_line: 'A&B', imprint: 'P"', lang: 'ko' }, g, '').html;
  assert.ok(h.includes('S&lt;') && h.includes('A&amp;B') && h.includes('P&quot;'));
});
test('ebook cover: one section.ecover, escaped, image or accent', () => {
  const h = ebookCoverHtml({ title: '<T>', subtitle: 'S&', author_line: '"A"', lang: 'ko' });
  assert.ok(h.startsWith('<section class="ecover"') && h.endsWith('</section>'));
  assert.equal(h.split('<section').length - 1, 1);
  assert.ok(h.includes('&lt;T&gt;') && h.includes('S&amp;') && h.includes('&quot;A&quot;'));
  assert.ok(h.includes('#8a5a44') && !h.includes('<img'));
  assert.ok(ebookCoverHtml({ title: 'T', lang: 'en', imageUrl: 'https://x/a.png' }).includes('<img class="ec-img" src="https://x/a.png"'));
});
