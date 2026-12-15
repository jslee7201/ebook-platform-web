import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tocHtml, frontMatterHtml, ebookCoverPlaceholder } from '../lib/frontmatter.ts';

const hs = [{ level: 1, text: '1장 <뼈> & 관절', page: 3, id: 'ch1' }, { level: 2, text: '1.1 개요', page: 4, id: null }] as const;
test('toc escapes and numbers', () => { const h = tocHtml([...hs], 'ko'); assert.ok(h.includes('1장 &lt;뼈&gt; &amp; 관절')); assert.ok(h.includes('href="#ch1"')); assert.ok(/1\.1 개요[\s\S]*4/.test(h)); assert.ok(!h.includes('href="#null"')); });
test('colophon omits empty fields', () => { const h = frontMatterHtml({ title: 'T', lang: 'ko', isbn: '9780306406157', colophon: { edition: '1판', price: '' } }, []); assert.ok(h.includes('1판')); assert.ok(h.includes('9780306406157')); assert.ok(!h.includes('정가')); });
test('title escaped', () => assert.ok(frontMatterHtml({ title: 'A "B" <C>', lang: 'en' }, []).includes('A &quot;B&quot; &lt;C&gt;')));

test('front matter order: title, colophon, toc', () => {
  const h = frontMatterHtml({ title: 'T', lang: 'ko' }, [...hs]);
  assert.ok(h.indexOf('fm-title') < h.indexOf('fm-colophon') && h.indexOf('fm-colophon') < h.indexOf('fm-toc'));
});
test('english labels and imprint fallback', () => {
  const h = frontMatterHtml({ title: 'T', lang: 'en', imprint: 'P & Co', colophon: { price: '$10', copyright_note: 'All rights <reserved>' } }, []);
  assert.ok(h.includes('Price')); assert.ok(h.includes('Imprint')); assert.ok(h.includes('P &amp; Co'));
  assert.ok(h.includes('All rights &lt;reserved&gt;')); assert.ok(!h.includes('정가'));
  assert.ok(tocHtml([], 'en').includes('Contents'));
});
test('ebook cover placeholder escapes', () => {
  const h = ebookCoverPlaceholder({ title: '<T>', subtitle: 'S&', author_line: '"A"', lang: 'ko' });
  assert.ok(h.startsWith('<section class="ecover"')); assert.ok(h.includes('&lt;T&gt;')); assert.ok(h.includes('S&amp;')); assert.ok(h.includes('&quot;A&quot;'));
});
