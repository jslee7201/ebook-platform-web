import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultsFor, BOOK_KINDS, POD_DEFAULTS } from '../lib/profiles.ts';

test('의학·건강 에세이 기본값', () => assert.deepEqual(defaultsFor('essay'), { template: '일반', theme: 'essay', size: 'shin', outputs: ['print', 'ebook', 'cover'] }));
test('강의교재 기본값', () => assert.deepEqual(defaultsFor('textbook'), { template: '학습서', theme: 'medical', size: 'b5', outputs: ['print', 'ebook', 'cover'] }));
test('전문서·일반 단행본·건강실용서 기본값', () => {
  assert.deepEqual(defaultsFor('professional'), { template: '일반', theme: 'medical', size: 'b5', outputs: ['print'] });
  assert.equal(defaultsFor('general').theme, 'modern');
  assert.equal(defaultsFor('practical').theme, 'health');
});
test('모르는 분야이거나 비어 있으면 전문서 기본값을 쓴다', () => {
  for (const k of [null, undefined, '', 'exam?']) assert.deepEqual(defaultsFor(k), defaultsFor('professional'));
});
test('분야 목록과 이름', () => assert.deepEqual(BOOK_KINDS.map(k => k.name), ['전문서', '강의교재', '의학·건강 에세이', '일반 단행본', '건강실용서']));
test('돌려준 기본값을 고쳐도 원래 기본값은 바뀌지 않는다', () => { defaultsFor('essay').outputs.push('x' as any); assert.equal(defaultsFor('essay').outputs.length, 3); });
test('인쇄(POD) 기본값: 종이 두께·재단 여백·제본·쪽 단위', () => assert.deepEqual(POD_DEFAULTS, { paper_mm: 0.1, bleed_mm: 3, binding: 'perfect', pad_unit: 2 }));
