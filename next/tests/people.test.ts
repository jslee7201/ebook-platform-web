import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorLines, people } from '../lib/people.ts';
import { frontMatterHtml } from '../lib/frontmatter.ts';
import { ebookCoverHtml } from '../lib/cover.ts';
import { buildEpub } from '../lib/epub.ts';
import { epubFixture } from './epubFixture.ts';

const L = 'Ann Lee · Bob Kim 지음 / 홍길동 · 김철수 공역';
test('저자와 역자를 나눔', () => {
  assert.deepEqual(authorLines(L), ['Ann Lee · Bob Kim 지음', '홍길동 · 김철수 공역']);
  assert.deepEqual(people(L), [{ name: 'Ann Lee', role: 'aut' }, { name: 'Bob Kim', role: 'aut' }, { name: '홍길동', role: 'trl' }, { name: '김철수', role: 'trl' }]);
});
test('역할 말이 없으면 적힌 그대로', () => {
  for (const s of ['홍길동', 'Lee, Ann', '가 / 나', '가 지음 / 나']) { assert.deepEqual(authorLines(s), [s]); assert.deepEqual(people(s), [{ name: s, role: null }]); }
  assert.deepEqual(people(''), []);
});
test('속표지·판권면·표지는 두 줄로', () => {
  const two = 'Ann Lee · Bob Kim 지음<br/>홍길동 · 김철수 공역';
  assert.equal(frontMatterHtml({ title: 'T', author_line: L, lang: 'ko' }, []).split(two).length, 3);
  assert.ok(ebookCoverHtml({ title: 'T', author_line: L, lang: 'ko' }).includes(two));
});
test('EPUB: 저자는 creator, 역자는 contributor', async () => {
  const { input, images } = epubFixture();
  const fs = await buildEpub({ ...input, book: { ...input.book, author_line: L } }, images);
  const opf = String(fs.find(f => f.path.endsWith('.opf'))!.data);
  assert.ok(opf.includes('<dc:creator id="p1">Ann Lee</dc:creator>') && opf.includes('<meta refines="#p1" property="role" scheme="marc:relators">aut</meta>'), opf);
  assert.ok(opf.includes('<dc:contributor id="p3">홍길동</dc:contributor>') && opf.includes('<meta refines="#p3" property="role" scheme="marc:relators">trl</meta>'), opf);
});
