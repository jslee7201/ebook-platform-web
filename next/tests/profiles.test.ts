import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultsFor, BOOK_KINDS, POD_DEFAULTS } from '../lib/profiles.ts';

test('essay defaults', () => assert.deepEqual(defaultsFor('essay'), { template: '일반', theme: 'essay', size: 'shin', outputs: ['print', 'ebook', 'cover'] }));
test('textbook defaults', () => assert.deepEqual(defaultsFor('textbook'), { template: '학습서', theme: 'medical', size: 'b5', outputs: ['print', 'ebook', 'cover'] }));
test('professional/general/practical', () => {
  assert.deepEqual(defaultsFor('professional'), { template: '일반', theme: 'medical', size: 'b5', outputs: ['print'] });
  assert.equal(defaultsFor('general').theme, 'modern');
  assert.equal(defaultsFor('practical').theme, 'health');
});
test('unknown or empty kind falls back to professional', () => {
  for (const k of [null, undefined, '', 'exam?']) assert.deepEqual(defaultsFor(k), defaultsFor('professional'));
});
test('kind list', () => assert.deepEqual(BOOK_KINDS.map(k => k.name), ['전문서', '강의교재', '의학·건강 에세이', '일반 단행본', '건강실용서']));
test('returned defaults are copies', () => { defaultsFor('essay').outputs.push('x' as any); assert.equal(defaultsFor('essay').outputs.length, 3); });
test('pod defaults', () => assert.deepEqual(POD_DEFAULTS, { paper_mm: 0.1, bleed_mm: 3, color: 'mono', binding: 'perfect', pad_unit: 2 }));
