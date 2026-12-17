import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockRow, badTypes, BLOCK_TYPES } from '../lib/blockrows.ts';

test('blockRow: 부가 칸을 그대로 보존, id는 뺌', () => {
  const r = blockRow('m1', { seq: 3, page: 2, type: 'h1', text: 'T', bbox: { x: 0, y: 0, w: 1, h: 1 }, flags: ['a'], edited: true, meta: { orig: 'heading' }, infer_rule: 'PDF: 큰 글씨', infer_confidence: '높음', confirmed_by: 'u1', confirmed_at: '2026-12-17T00:00:00Z', id: 9 });
  assert.deepEqual(r, { manuscript_id: 'm1', seq: 3, page: 2, type: 'h1', text: 'T', bbox: { x: 0, y: 0, w: 1, h: 1 }, flags: ['a'], edited: true, meta: { orig: 'heading' }, infer_rule: 'PDF: 큰 글씨', infer_confidence: '높음', confirmed_by: 'u1', confirmed_at: '2026-12-17T00:00:00Z' });
  assert.equal('id' in r, false);
});

test('blockRow: 빈 블록 기본값', () => {
  assert.deepEqual(blockRow('m1', { seq: 1, page: 1, type: 'para', text: '' }), { manuscript_id: 'm1', seq: 1, page: 1, type: 'para', text: '', bbox: null, flags: [], edited: false, meta: null, infer_rule: null, infer_confidence: null, confirmed_by: null, confirmed_at: null });
});

test('badTypes: 허용 목록 밖 종류만 모음', () => {
  assert.equal(BLOCK_TYPES.includes('dialog'), true);
  assert.deepEqual(badTypes([{ type: 'para' }, { type: 'dialog' }, { type: 'zzz' }, { type: 'zzz' }, {}]), ['zzz', 'undefined']);
  assert.deepEqual(badTypes([{ type: 'skip' }]), []);
});
