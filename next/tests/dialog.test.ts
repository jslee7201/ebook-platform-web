import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDialogs, isQuoteOnly } from '../lib/dialog.ts';

const B = (seq: number, type: string, text: string) => ({ seq, type, text });

test('isQuoteOnly: 따옴표 묶음만', () => {
  for (const s of ['“신경계 진찰은?”', '“네…”', '“A.” “B.”', '  "OK."  ', '「예」']) assert.equal(isQuoteOnly(s), true, s);
  for (const s of ['“좌측 팔 grade 1”는 근력 등급', '“주사도 안 했는데요.” 딸이 물었다.', '평범한 문장', '“열린 채']) assert.equal(isQuoteOnly(s), false, s);
});

test('규칙 1', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“과거력은?”'), B(2, 'para', '설명 문장이다.')]), [1]);
});

test('종류 제한', () => {
  assert.deepEqual(findDialogs([B(1, 'h2', '“제목 같은 인용”'), B(2, 'dialog', '“이미”'), B(3, 'label', '“그림 속”')]), []);
});

test('규칙 2: 각주 건너뜀', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“교수님, 55세 남자분인데요,'), B(2, 'label', '*'), B(3, 'para', '좌측 다리는 grade 3입니다.”'), B(4, 'para', '본문.')]), [1, 3]);
});

test('규칙 2: 두 블록 이어짐', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“시간이 곧'), B(2, 'para', '뇌다. 그래서 말해.'), B(3, 'para', '줄어든다는 뜻이야.”'), B(4, 'para', '만약 늦었다면.')]), [1, 2, 3]);
});

test('규칙 2: 닫힌 뒤 설명', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“그만하자'), B(2, 'para', '이제.” 그가 말했다.')]), [1]);
});

test('규칙 2: skip 건너뜀', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“가자'), B(2, 'skip', '12'), B(3, 'para', '지금.”')]), [1, 3]);
});

test('규칙 2: 안 닫힘, 제목에서 멈춤', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“열린 채'), B(2, 'para', '본문 하나'), B(3, 'h2', '소제목'), B(4, 'para', '본문 둘')]), [1]);
});

test('규칙 2: 새 여는 따옴표에서 멈춤', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“열린 채'), B(2, 'para', '“새 대화”')]), [1, 2]);
});

test('규칙 2: 4개 넘게 안 닫힘', () => {
  const bl = [B(1, 'para', '“열린 채'), ...[2, 3, 4, 5, 6].map(n => B(n, 'para', '본문 ' + n)), B(7, 'para', '끝.”')];
  assert.deepEqual(findDialogs(bl), [1]);
});

test('규칙 2: 정확히 4개 모으고 닫히면 대화', () => {
  const bl = [B(1, 'para', '“열린 채'), ...[2, 3, 4, 5].map(n => B(n, 'para', '본문 ' + n)), B(6, 'para', '끝.”')];
  assert.deepEqual(findDialogs(bl), [1, 2, 3, 4, 5, 6]);
});

test('규칙 3: 따옴표 사이 글자', () => {
  assert.deepEqual(findDialogs([B(1, 'para', '“출혈입니다”와 “출혈은 없습니다.”')]), []);
});

test('사람이 확인한(confirmed_at) 따옴표 문단은 다시 바꾸지 않음', () => {
  const bl = [{ ...B(1, 'para', '“네.”'), confirmed_at: '2026-12-18T00:00:00Z' }, B(2, 'para', '“아니요.”')];
  assert.deepEqual(findDialogs(bl), [2]);
});

test('확인된 문단도 이어 읽기에는 그대로 참여, 결과에는 빠짐', () => {
  const bl = [B(1, 'para', '“열린 채'), { ...B(2, 'para', '중간'), confirmed_at: 'x' }, B(3, 'para', '끝.”')];
  assert.deepEqual(findDialogs(bl), [1, 3]);
});

test('이미 dialog인 문단이 끼어 있어도 이어 읽기가 이어지고 다시 돌려주지 않음', () => {
  const bl = [B(1, 'para', '“열린 채'), B(2, 'dialog', '중간'), B(3, 'para', '끝.”')];
  assert.deepEqual(findDialogs(bl), [1, 3]);
});
