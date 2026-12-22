import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCoverHtml, ebookCoverHtml } from '../lib/cover.ts';
import { coverGeometry } from '../lib/pod.ts';

const g = coverGeometry({ w: 152, h: 225 }, 10, 3);
test('표지 전체 크기(앞·책등·뒤+재단 여백)가 @page에 들어간다', () => assert.ok(buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('size:320mm 231mm')));
test('책등이 넓으면 책등 글자를 세로로 넣는다', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, g, ''); assert.equal(r.spineText, true); assert.ok(r.html.includes('vertical-rl')); });
test('책등이 6mm보다 얇으면 책등 글자를 넣지 않는다', () => { const r = buildCoverHtml({ title: '책 제목', lang: 'ko' }, coverGeometry({ w: 152, h: 225 }, 5.9, 3), ''); assert.equal(r.spineText, false); assert.ok(!r.html.includes('vertical-rl')); });
test('제목·뒤표지 글의 특수문자를 이스케이프한다', () => { const h = buildCoverHtml({ title: '<b>&', back_text: '"x"', lang: 'en' }, g, '').html; assert.ok(h.includes('&lt;b&gt;&amp;')); assert.ok(h.includes('&quot;x&quot;')); });
test('ISBN을 줬을 때만 뒤표지에 넣는다', () => { assert.ok(buildCoverHtml({ title: 'T', lang: 'ko', isbn: '9780306406157' }, g, '').html.includes('9780306406157')); assert.ok(!buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('ISBN')); });

// 추가: 배치·그림·색·e-book 앞표지
test('앞·책등·뒤표지를 계산된 위치에 놓고, 여백 0, 글꼴 링크는 유지한다', () => {
  const h = buildCoverHtml({ title: 'T', lang: 'ko' }, g, '<link rel="stylesheet" href="f.css">').html;
  assert.ok(h.includes('@page{size:320mm 231mm;margin:0}'));
  assert.ok(h.includes('left:0mm;width:155mm') && h.includes('left:155mm;width:10mm') && h.includes('left:165mm;width:155mm'));
  assert.ok(h.includes('<link rel="stylesheet" href="f.css">'));
  assert.ok(!h.includes('bleed:'));
});
test('앞표지 그림이 있으면 앞면을 채우고, 없으면 강조색으로 채운다', () => {
  const withImg = buildCoverHtml({ title: 'T', lang: 'ko', imageUrl: 'https://x/a.jpg?t=1&u=2' }, g, '').html;
  assert.ok(withImg.includes('src="https://x/a.jpg?t=1&amp;u=2"'));
  const plain = buildCoverHtml({ title: 'T', lang: 'ko', accent: '#123456' }, g, '').html;
  assert.ok(plain.includes('#123456') && !plain.includes('<img'));
  assert.ok(buildCoverHtml({ title: 'T', lang: 'ko' }, g, '').html.includes('#8a5a44'));
  assert.ok(!buildCoverHtml({ title: 'T', lang: 'ko', accent: 'red;}body{x' }, g, '').html.includes('body{x'));
});
test('책등·앞표지에 부제·저자·출판사가 들어간다(이스케이프)', () => {
  const h = buildCoverHtml({ title: 'T', subtitle: 'S<', author_line: 'A&B', imprint: 'P"', lang: 'ko' }, g, '').html;
  assert.ok(h.includes('S&lt;') && h.includes('A&amp;B') && h.includes('P&quot;'));
});
test('e-book 표지: section.ecover 하나, 이스케이프, 그림 또는 강조색', () => {
  const h = ebookCoverHtml({ title: '<T>', subtitle: 'S&', author_line: '"A"', lang: 'ko' });
  assert.ok(h.startsWith('<section class="ecover"') && h.endsWith('</section>'));
  assert.equal(h.split('<section').length - 1, 1);
  assert.ok(h.includes('&lt;T&gt;') && h.includes('S&amp;') && h.includes('&quot;A&quot;'));
  assert.ok(h.includes('#8a5a44') && !h.includes('<img'));
  assert.ok(ebookCoverHtml({ title: 'T', lang: 'en', imageUrl: 'https://x/a.png' }).includes('<img class="ec-img" src="https://x/a.png"'));
});
