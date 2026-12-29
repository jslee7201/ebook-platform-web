import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PkgBuild } from '../lib/engine/pkgbuild.js';

const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const T = (meta: unknown, text = '') => ({ seq: 2, type: 'table', text, meta });
const rows = { head: ['구분', '값'], rows: [['가', '1']] };
const pkg = (block: unknown, lang = 'ko') => PkgBuild.build({ template: tpl, book: { title: 'T' }, lang, chapters: [{ id: 'S1', no: 1, label: 'x', blocks: [{ seq: 1, type: 'h1', text: '장' }, block].filter(Boolean) }], figures: [], videos: [], qrBase: '' } as never);
const html = (block: unknown, lang?: string) => pkg(block, lang).chapters[0].blocks.map((b: { html: string }) => b.html).join('').replaceAll(' style="break-after:avoid"', '');   // 붙임 표시는 tablekeep.test.ts에서 확인

test('표 번호와 제목이 표 위에 들어감', () => {
  const h = html(T({ no: '2.1', caption: '가상 표 <A>', ...rows }));
  assert.ok(h.includes('<div class="tbl-wrap"><div class="tbl-cap"><b>표 2.1</b> 가상 표 &lt;A&gt;</div><table><thead>'), h);
});

test('영어 책과 영어 원고의 표는 Table로 표기', () => {
  assert.ok(html(T({ no: '1.1', caption: 'Parts.', ...rows }), 'en').includes('<b>Table 1.1</b> Parts.'));
  assert.ok(html(T({ no: '1.1', caption: 'Parts.', ...rows }, 'Table 1.1 Parts.\n구분 | 값')).includes('<b>Table 1.1</b> Parts.'));
});

test('번호나 제목이 없으면 있는 것만, 둘 다 없으면 제목 줄을 만들지 않음', () => {
  assert.ok(html(T({ no: '', caption: '제목만', ...rows })).includes('<div class="tbl-cap">제목만</div>'));
  assert.ok(html(T({ no: '3', caption: null, ...rows })).includes('<div class="tbl-cap"><b>표 3</b></div>'));
  assert.ok(!html(T(rows)).includes('tbl-cap'));
});

test('표가 없는 책의 스타일은 바뀌지 않음', () => {
  assert.ok(!pkg(null).css.includes('tbl-cap'));
  assert.ok(pkg(T(rows)).css.includes('tbl-cap'));
});
