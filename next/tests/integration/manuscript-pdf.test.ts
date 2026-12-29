// 통합: 실제 PDF(web/samples) → pdf.js 글자 위치 → PDF 변환기(P-02·P-16·P-17) → 편집 지시문 분리 → 저장 행 검사
// 화면은 pdf.js 3.11.174를 CDN에서 불러옵니다. 시험은 같은 판(pdfjs-dist 3.11.174)의 Node용 빌드를 씁니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PdfConvert } from '../../lib/engine/pdfconvert.js';
import { NoteSplit } from '../../lib/engine/notesplit.js';
import { blockRow, badTypes } from '../../lib/blockrows.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const require = createRequire(import.meta.url);
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const sample = (name: string) => new URL(`../../../samples/${name}`, import.meta.url);
const open = async (name: string) => pdfjs.getDocument({ data: new Uint8Array(readFileSync(sample(name))), verbosity: 0, isEvalSupported: false }).promise;

test('P-02: 2단 쪽을 판정하고 왼쪽 단을 다 읽은 뒤 오른쪽 단을 읽는다', async () => {
  const { blocks, stats } = await PdfConvert.convert(await open('twocol_sample.pdf'));
  assert.equal(stats.pages, 2);
  assert.equal(stats.twoColPages, 2);
  // 쪽마다 제목이 맨 앞, 캡션이 맨 뒤 (단 순서가 섞이지 않음)
  for (const pg of [1, 2]) {
    const onPage = blocks.filter((b: any) => b.page === pg);
    assert.equal(onPage[0].type, 'heading');
    assert.match(onPage[0].text, new RegExp(`^${pg}\\. 세포의 구조와 기능$`));
    assert.equal(onPage.at(-1).type, 'caption');
    // 샘플은 왼쪽 단 [세포는·세포질·핵], 오른쪽 단 [핵·세포질·세포는]. 줄 순서로 읽으면 두 단이 번갈아 섞임
    const starts = onPage.filter((b: any) => b.type === 'para').map((b: any) => b.text.slice(0, 3));
    assert.deepEqual(starts, ['세포는', '세포질', '핵은 ', '핵은 ', '세포질', '세포는']);
  }
});

test('P-16: 줄 단위로 끊긴 글을 한 문단으로 잇는다(한글 줄끝 띄어쓰기 포함)', async () => {
  const { blocks } = await PdfConvert.convert(await open('twocol_sample.pdf'));
  const para = blocks.find((b: any) => b.type === 'para' && b.text.startsWith('핵은 유전 정보를'));
  assert.ok(para, '핵 문단이 있어야 함');
  assert.equal(para.text, '핵은 유전 정보를 담고 있는 세포의 조절 중심이다. 핵막에는 핵구멍이 있어 물질이 드나들며, 핵 안의 핵소체에서는 리보소체를 만드는 데 필요한 RNA가 합성된다.');
  // 문단은 여러 줄을 합친 것이어야 함(줄 하나 = 블록 하나가 아님)
  assert.ok(blocks.filter((b: any) => b.type === 'para').every((b: any) => b.text.length > 60));
});

test('P-17: 캡션은 캡션으로, 그림 속 글자는 본문과 분리하고 머리글·쪽번호는 뺀다', async () => {
  const { blocks, stats } = await PdfConvert.convert(await open('twocol_sample.pdf'));
  const caps = blocks.filter((b: any) => b.type === 'caption').map((b: any) => b.text);
  assert.deepEqual(caps, ['그림 1.1 세포의 일반 구조. 세포막, 세포질, 핵으로 이루어진 모식도이다.', '그림 2.1 세포의 일반 구조. 세포막, 세포질, 핵으로 이루어진 모식도이다.']);
  const labels = blocks.filter((b: any) => b.type === 'label');
  assert.deepEqual(labels.map((b: any) => b.text), ['세포막', '핵', '세포막', '핵']);
  assert.ok(labels.every((b: any) => b.flags.includes('그림 속 글자로 추정')));
  // 머리글(쪽마다 반복)과 쪽번호는 블록이 되지 않음
  assert.ok(!blocks.some((b: any) => /변환 시험용 샘플/.test(b.text) || /^\d+$/.test(b.text.trim())));
  assert.equal(stats.count.para, 12);
  // 모든 블록은 원본 위치(bbox)를 가져 확인 화면에서 원본 옆에 표시할 수 있음
  assert.ok(blocks.every((b: any) => b.bbox && b.bbox.w > 0 && b.bbox.h > 0));
});

test('변환 결과 → 저장 행: 순서 번호가 이어지고 블록 종류가 DB 허용 목록 안', async () => {
  const { blocks } = await PdfConvert.convert(await open('twocol_sample.pdf'));
  const ns: any = NoteSplit.apply(blocks, {});
  assert.equal(ns.notes.length, 0);   // 본문에 편집 지시문 없음 → 오탐 0
  const rows = ns.blocks.map((b: any) => blockRow('ms-1', b));
  assert.deepEqual(rows.map((r: any) => r.seq), rows.map((_: unknown, i: number) => i));
  assert.deepEqual(badTypes(rows), []);
  assert.ok(rows.every((r: any) => r.manuscript_id === 'ms-1' && Array.isArray(r.flags)));
});

test('P-01: 글자층이 없는 PDF(스캔본)는 변환기가 블록을 만들지 않는다 → OCR 경로가 필요', async () => {
  const pdf = await open('ocr_sample.pdf');
  for (let n = 1; n <= pdf.numPages; n++) {
    const tc = await (await pdf.getPage(n)).getTextContent();
    assert.equal(tc.items.filter((i: any) => i.str.trim()).length, 0, `${n}쪽에 글자층이 없어야 함`);
  }
  const { blocks, stats } = await PdfConvert.convert(pdf);
  assert.equal(stats.pages, 2);
  assert.equal(blocks.length, 0);
});
