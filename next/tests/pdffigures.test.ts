import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normNo, parseCaption, captionsOf, keepImage, pairImages, fileNameFor, mergeSourceFiles, staleFiles,
  type PageImage, type CaptionBlock, type Box,
} from '../lib/pdffigures.ts';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const img = (page: number, key: string, b: Box, px = 800): PageImage => ({ page, key, box: b, pxW: px, pxH: px });
const cap = (seq: number, page: number, no: string, bbox: Box | null, order = seq, type = 'para'): CaptionBlock =>
  ({ seq, page, type, text: `[그림 ${no}] 설명 ${no}`, bbox, order });
const keys = (xs: PageImage[]) => xs.map((i) => i.key);

test('그림 설명에서 번호·내용 읽기, 번호 표기 통일 (parseCaption·normNo)', () => {
  assert.deepEqual(parseCaption('[그림 1-1] 어느 휴일 당직'), { no: '1-1', caption: '어느 휴일 당직' });
  assert.deepEqual(parseCaption('[그림 연구 이야기 2-1] 1,452장'), { no: '연구 이야기 2-1', caption: '1,452장' });
  assert.equal(normNo(' 1–1 '), '1-1');
  assert.equal(normNo('1—2'), '1-2');
  assert.equal(normNo('연구   이야기 2-1'), '연구 이야기 2-1');
  assert.equal(parseCaption('그림 1-1은 다음과 같다.'), null);
  assert.equal(parseCaption('본문 [그림 1-1] 참고'), null);
});

test('captionsOf: skip 제외', () => {
  const r = captionsOf([cap(1, 1, '1-1', box(0, 0.8, 1, 0.05)), cap(2, 1, '1-2', null, 2, 'skip'), { seq: 3, page: 1, type: 'para', text: '본문', bbox: null, order: 3 }]);
  assert.equal(r.length, 1);
  assert.equal(r[0].no, '1-1');
  assert.equal(r[0].seq, 1);
});

test('너무 작은 이미지는 그림에서 뺀다 (keepImage)', () => {
  assert.equal(keepImage(img(1, 'a', box(0, 0, 0.5, 0.5))), true);
  assert.equal(keepImage({ page: 1, key: 'a', box: box(0, 0, 0.5, 0.5), pxW: 140, pxH: 800 }), false);
  assert.equal(keepImage({ page: 1, key: 'a', box: box(0, 0, 0.1, 0.2), pxW: 800, pxH: 800 }), false); // 2%
  assert.equal(keepImage({ page: 1, key: 'a', box: box(0, 0, 0.2, 0.2), pxW: 150, pxH: 150 }), true);
});

test('같은 쪽 이미지 둘 + 설명 둘 → 각자 아래 설명', () => {
  const a = img(1, 'a', box(0.1, 0.1, 0.8, 0.25));
  const b = img(1, 'b', box(0.1, 0.5, 0.8, 0.25));
  const p = pairImages([a, b], [cap(1, 1, '1-1', box(0.1, 0.4, 0.8, 0.03)), cap(2, 1, '1-2', box(0.1, 0.8, 0.8, 0.03))]);
  assert.equal(p.figures.length, 2);
  assert.deepEqual(keys(p.figures[0].images), ['a']);
  assert.deepEqual(keys(p.figures[1].images), ['b']);
  assert.equal(p.figures[0].no, '1-1');
  assert.equal(p.figures[0].caption, '설명 1-1');
  assert.equal(p.figures[0].page, 1);
  assert.equal(p.orphans.length, 0);
  assert.equal(p.noImage.length, 0);
});

test('2단: x 겹치는 설명 우선', () => {
  const left = img(1, 'L', box(0, 0.1, 0.45, 0.3));
  const right = img(1, 'R', box(0.55, 0.1, 0.45, 0.3));
  // 오른쪽 설명이 더 가깝지만 왼쪽 그림은 왼쪽 설명(더 아래)에 붙어야 함
  const p = pairImages([left, right], [
    cap(1, 1, '2-2', box(0.55, 0.42, 0.45, 0.03)),
    cap(2, 1, '2-1', box(0, 0.5, 0.45, 0.03)),
  ]);
  const by = Object.fromEntries(p.figures.map((f) => [f.no, keys(f.images)]));
  assert.deepEqual(by['2-1'], ['L']);
  assert.deepEqual(by['2-2'], ['R']);
});

test('겹치는 설명이 없으면 x와 무관하게 가장 가까운 아래 설명', () => {
  const a = img(1, 'a', box(0, 0.1, 0.3, 0.3));
  const p = pairImages([a], [cap(1, 1, '1-1', box(0.6, 0.5, 0.3, 0.03))]);
  assert.deepEqual(keys(p.figures[0].images), ['a']);
});

test('쪽 끝 이미지 + 다음 쪽 첫 설명 → 넘김', () => {
  const a = img(1, 'a', box(0.1, 0.6, 0.8, 0.35));
  const p = pairImages([a], [cap(1, 2, '1-1', box(0.1, 0.1, 0.8, 0.03))]);
  assert.equal(p.figures.length, 1);
  assert.deepEqual(keys(p.figures[0].images), ['a']);
  assert.equal(p.figures[0].page, 2);
});

test('다음 쪽 첫 설명 위에 이미지가 있으면 넘기지 않음 → orphan', () => {
  const a = img(1, 'a', box(0.1, 0.6, 0.8, 0.35));
  const b = img(2, 'b', box(0.1, 0.05, 0.8, 0.3));
  const p = pairImages([a, b], [cap(1, 2, '1-1', box(0.1, 0.4, 0.8, 0.03))]);
  assert.deepEqual(keys(p.figures[0].images), ['b']);
  assert.deepEqual(keys(p.orphans), ['a']);
});

test('쪽에 남은 설명이 있으면 넘김 안 함', () => {
  const a = img(1, 'a', box(0.1, 0.1, 0.8, 0.3));
  const p = pairImages([a], [cap(1, 1, '1-1', box(0.1, 0.5, 0.8, 0.03)), cap(2, 2, '1-2', box(0.1, 0.1, 0.8, 0.03))]);
  assert.deepEqual(keys(p.figures[0].images), ['a']);
  assert.equal(p.figures[0].no, '1-1');
  assert.equal(p.noImage.length, 1);
  assert.equal(p.noImage[0].no, '1-2');
});

test('같은 설명 아래 이미지 둘(나란히) → 왼→오른, 위아래면 위→아래', () => {
  const r = img(1, 'r', box(0.52, 0.1, 0.43, 0.3));
  const l = img(1, 'l', box(0.05, 0.12, 0.43, 0.3));
  const p = pairImages([r, l], [cap(1, 1, '3-1', box(0.1, 0.6, 0.8, 0.03))]);
  assert.deepEqual(keys(p.figures[0].images), ['l', 'r']);
  const t = img(1, 't', box(0.1, 0.05, 0.8, 0.2));
  const u = img(1, 'u', box(0.1, 0.3, 0.8, 0.2));
  const q = pairImages([u, t], [cap(1, 1, '3-2', box(0.1, 0.6, 0.8, 0.03))]);
  assert.deepEqual(keys(q.figures[0].images), ['t', 'u']);
});

test('이미지 없는 설명 → noImage', () => {
  const p = pairImages([], [cap(1, 1, '1-1', box(0, 0.5, 1, 0.03))]);
  assert.equal(p.figures.length, 0);
  assert.equal(p.noImage.length, 1);
  assert.equal(p.noImage[0].no, '1-1');
  assert.equal(p.noImage[0].caption, '설명 1-1');
});

test('반복 key → orphans 한 번만, 작은 이미지는 버림', () => {
  const imgs = [
    img(1, 'bg', box(0, 0, 1, 1)), img(2, 'bg', box(0, 0, 1, 1)), img(3, 'bg', box(0, 0, 1, 1)),
    img(1, 'tiny', box(0.1, 0.1, 0.5, 0.5), 140),
  ];
  const p = pairImages(imgs, []);
  assert.deepEqual(keys(p.orphans), ['bg']);
  assert.equal(p.orphans[0].page, 1);
  assert.equal(p.figures.length, 0);
});

test('상자 없는 설명은 쪽 맨 아래, order로 구분', () => {
  const a = img(1, 'a', box(0.1, 0.1, 0.8, 0.3));
  const p = pairImages([a], [cap(2, 1, '1-2', null, 2), cap(1, 1, '1-1', null, 1)]);
  assert.equal(p.figures.length, 1);
  assert.equal(p.figures[0].no, '1-1');
  assert.equal(p.noImage[0].no, '1-2');
});

test('그림 번호로 파일 이름 만들기 (fileNameFor)', () => {
  assert.equal(fileNameFor('1-1', 1), 'PDF-1-1-1.jpg');
  assert.equal(fileNameFor('연구 이야기 2-1', 1), 'PDF-연구이야기2-1-1.jpg');
  assert.equal(fileNameFor('1–2', 3), 'PDF-1-2-3.jpg');
});

test('원본 파일 목록 합치기와 더 안 쓰는 PDF 그림 찾기 (mergeSourceFiles·staleFiles)', () => {
  const ex = ['S1.png', 'PDF-1-1-1.jpg', 'PDF-1-1-2.jpg'];
  assert.deepEqual(mergeSourceFiles(ex, ['PDF-1-1-1.jpg']), ['S1.png', 'PDF-1-1-1.jpg']);
  assert.deepEqual(staleFiles(ex, ['PDF-1-1-1.jpg']), ['PDF-1-1-2.jpg']);
  assert.deepEqual(mergeSourceFiles(null, ['PDF-1-1-1.jpg']), ['PDF-1-1-1.jpg']);
  assert.deepEqual(staleFiles(null, ['PDF-1-1-1.jpg']), []);
});
