import { test } from 'node:test';
import assert from 'node:assert/strict';
import { printFrame } from '../lib/printFrame.ts';

function setup(print: () => void) {
  const spread = { textContent: 'css' as string | null }, doc = { title: '안쪽', getElementById: (id: string) => id === '__spread' ? spread : null };
  return { spread, doc, top: { title: '화면' }, fr: { contentDocument: doc, contentWindow: { print } } };
}
test('인쇄하는 동안만 제목이 파일 이름이고 펼침면 모양이 빠짐', () => {
  let seen: unknown[] = [];
  const x = setup(() => { seen = [x.top.title, x.doc.title, x.spread.textContent]; });
  printFrame(x.fr, '예시 책_인쇄용', x.top);
  assert.deepEqual(seen, ['예시 책_인쇄용', '예시 책_인쇄용', '']);
  assert.deepEqual([x.top.title, x.doc.title, x.spread.textContent], ['화면', '안쪽', 'css']);
});
test('인쇄가 실패해도 되돌림', () => {
  const x = setup(() => { throw new Error('no'); });
  assert.throws(() => printFrame(x.fr, 'a', x.top));
  assert.deepEqual([x.top.title, x.doc.title, x.spread.textContent], ['화면', '안쪽', 'css']);
});
