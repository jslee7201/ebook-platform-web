import { test } from 'node:test';
import assert from 'node:assert/strict';
import { convertStatus } from '../lib/convertstatus.ts';

const base = { numPages: 10, reviewed: 0, pending: 0, prev: '변환됨', reconverted: false };
test('쪽 확인 진행에 따라: 변환됨 → 확인 중 → 확인 완료', () => {
  assert.equal(convertStatus(base), '변환됨');
  assert.equal(convertStatus({ ...base, reviewed: 3 }), '확인 중');
  assert.equal(convertStatus({ ...base, reviewed: 10 }), '확인 완료');
});
test('확인 필요 지시문이 남으면 확인 완료가 아니라 확인 중', () => {
  assert.equal(convertStatus({ ...base, reviewed: 10, pending: 1 }), '확인 중');
});
test('이미 확인 완료인 원고를 고쳐 저장해도 확인 완료 유지(구조 확인 화면에서 완료한 경우)', () => {
  assert.equal(convertStatus({ ...base, prev: '확인 완료' }), '확인 완료');
  assert.equal(convertStatus({ ...base, prev: '확인 완료', reviewed: 2 }), '확인 완료');
});
test('다시 변환하면 확인을 처음부터(완료 유지 안 함)', () => {
  assert.equal(convertStatus({ ...base, prev: '확인 완료', reconverted: true }), '변환됨');
});
test('확인 완료였어도 새 확인 필요 지시문이 생기면 확인 중', () => {
  assert.equal(convertStatus({ ...base, prev: '확인 완료', pending: 2 }), '확인 중');
});
test('PDF 쪽 수를 모르면(0) 쪽 확인으로 완료되지 않음', () => {
  assert.equal(convertStatus({ ...base, numPages: 0, reviewed: 0 }), '변환됨');
});
test('다시 변환해도 모든 쪽을 확인했으면 확인 완료', () => {
  assert.equal(convertStatus({ ...base, prev: '확인 완료', reconverted: true, reviewed: 10 }), '확인 완료');
});
