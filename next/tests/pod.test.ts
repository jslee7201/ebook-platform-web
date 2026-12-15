import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spineMm, coverGeometry, padPages, normalizeIsbn, isbnValid } from '../lib/pod.ts';

test('spine', () => { assert.equal(spineMm(200, 0.1), 10); assert.equal(spineMm(70, 0.08), 2.8); assert.equal(spineMm(0, 0.1), 0); });
test('cover geometry shin', () => assert.deepEqual(coverGeometry({ w: 152, h: 225 }, 10, 3),
  { widthMm: 320, heightMm: 231, bleedMm: 3, panelMm: 152, spineMm: 10, backX: 3, spineX: 155, frontX: 165 }));
test('pad', () => { assert.equal(padPages(70, 2), 0); assert.equal(padPages(71, 2), 1); assert.equal(padPages(70, 16), 10); assert.equal(padPages(64, 16), 0); assert.equal(padPages(5, 1), 0); assert.equal(padPages(5, 0), 0); });
test('isbn', () => {
  assert.equal(isbnValid('9780306406157'), true);
  assert.equal(isbnValid('978-0-306-40615-7'), true);
  assert.equal(isbnValid(' 978 0306406157 '), true);
  assert.equal(isbnValid('9780306406158'), false);
  assert.equal(isbnValid('0306406152'), false);   // ISBN-10은 받지 않음
  assert.equal(isbnValid(''), false);
  assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
});
