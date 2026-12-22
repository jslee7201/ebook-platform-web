// 통합: HWPX 원고 → 구조 추정(S-05) → 편집 지시문 분리(S-01) → 저장 행(structured_blocks) 검사
// 화면(app/structure/Structure.tsx)의 변환 버튼이 하는 일을 DB 없이 그대로 이어서 돌립니다.
import './helpers/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeHwpx, p, tbl, CHAR, STYLE } from './helpers/fixtures.ts';
import { Hwpx } from '../../lib/engine/hwpx.js';
import { NoteSplit } from '../../lib/engine/notesplit.js';
import { badTypes } from '../../lib/blockrows.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NOTE_SURE = '편집자님, 이 문단 아래 그림을 크게 넣어 주세요.';
const NOTE_DOUBT = 'B에 백혈구 표기';

const manuscript = () => makeHwpx([
  tbl([['2.1', '세포의 구조'], ['Cell Structure']]),          // 2×2 표 상자 = 장 제목
  p('세포막 Cell Membrane', CHAR.bold),                         // 번호 없는 굵은 글씨(번호 제목 앞) = 중제목 추정
  p('세포막은 세포의 안과 밖을 나눈다.'),
  p('2.2 세포질 Cytoplasm', CHAR.normal, STYLE.outline2),      // 개요 2 스타일 = 추정 없이 중제목
  p('1) 사립체 Mitochondria', CHAR.bold),                       // '1) 제목' = 소제목
  p('기능', CHAR.bold),                                         // 번호 제목 뒤 굵은 글씨 = 세부 제목 추정
  p('사립체는 에너지를 만든다. 그림 2.1에서 볼 수 있다.'),
  p('그림 2.1 세포의 구조', CHAR.small),                         // 작은 글씨 캡션
  p(`핵은 세포의 조절 중심이다. ${NOTE_SURE}`),                  // 확실한 지시문(편집자 호칭)
  p(NOTE_DOUBT),                                                // 의심 지시문(작업 메모 명사형)
  tbl([['핵심 요약 Key Note · 세포는 기본 단위이다. · 핵은 조절 중심이다.']]),
  p('표 2.1 세포소기관'),
  tbl([['이름', '기능'], ['사립체', '에너지'], ['리보소체', '단백질 합성']]),
  p('참고문헌', CHAR.bold),
  p('홍길동. 사람해부학. 2020.'),
]);

// Structure.tsx와 같은 방식으로 저장할 행을 만듦
const toRows = (blocks: any[]) => blocks.map(b => ({
  seq: b.seq, type: b.type, text: Hwpx.blockText(b),
  meta: { id: b.id, no: b.no || null, en: b.en || null, caption: b.caption ?? null },
  infer_rule: b.infer?.rule || null, infer_confidence: b.infer?.confidence || null,
}));

test('S-05: 스타일이 있으면 그대로, 없으면 모양으로 제목을 추정하고 근거·확신도를 붙인다', async () => {
  const r: any = await Hwpx.convert(await manuscript(), { chapterId: 'ch02' });
  const heads = r.blocks.filter((b: any) => /^h[1-4]$/.test(b.type)).map((b: any) => [b.type, b.text, b.infer.confidence]);
  assert.deepEqual(heads, [
    ['h1', '세포의 구조', '높음'],
    ['h2', '세포막', '중간'],
    ['h2', '세포질', '스타일'],
    ['h3', '사립체', '높음'],
    ['h4', '기능', '중간'],
    ['h1', '참고문헌', '높음'],
  ]);
  // 영문 병기는 제목에서 떼어 en으로
  assert.equal(r.blocks.find((b: any) => b.text === '세포막').en, 'Cell Membrane');
  // 모든 추정 블록에는 사람이 읽을 근거가 있음
  for (const b of r.blocks.filter((x: any) => x.infer)) assert.ok(b.infer.rule.length > 0);
});

test('S-05: 그림 캡션·표·상자·참고문헌을 종류별 블록으로 나눈다', async () => {
  const r: any = await Hwpx.convert(await manuscript(), { chapterId: 'ch02' });
  const fig = r.blocks.find((b: any) => b.type === 'figure');
  assert.deepEqual([fig.no, fig.caption], ['2.1', '세포의 구조']);
  const t = r.blocks.find((b: any) => b.type === 'table');
  assert.deepEqual([t.no, t.caption, t.head, t.rows.length], ['2.1', '세포소기관', ['이름', '기능'], 2]);
  const box = r.blocks.find((b: any) => b.type === 'box');
  assert.equal(box.kind, '핵심 요약');
  assert.deepEqual(box.items, ['세포는 기본 단위이다.', '핵은 조절 중심이다.']);
  assert.deepEqual(r.blocks.filter((b: any) => b.type === 'ref').map((b: any) => b.text), ['홍길동. 사람해부학. 2020.']);
  // 블록 id는 장 id 기반으로 겹치지 않음
  assert.equal(new Set(r.blocks.map((b: any) => b.id)).size, r.blocks.length);
});

test('S-01: 변환 저장 때 확실한 지시문은 본문에서 빼 할 일로, 의심은 본문에 둔 채 판정 대기', async () => {
  const r: any = await Hwpx.convert(await manuscript(), { chapterId: 'ch02' });
  const ns: any = NoteSplit.apply(toRows(r.blocks), {});
  const sure = ns.notes.find((n: any) => n.note_text === NOTE_SURE);
  const doubt = ns.notes.find((n: any) => n.note_text === NOTE_DOUBT);
  assert.equal(sure.level, '확실'); assert.equal(sure.status, '지시문(할 일)');
  assert.equal(doubt.level, '의심'); assert.equal(doubt.status, '확인 필요');
  const after = (seq: number) => ns.blocks.find((b: any) => b.seq === seq).text;
  assert.equal(after(sure.block_seq), '핵은 세포의 조절 중심이다.');   // 지시문만 빠짐
  assert.equal(sure.block_after, '핵은 세포의 조절 중심이다.');
  assert.equal(after(doubt.block_seq), NOTE_DOUBT);                  // 의심은 그대로 둠
  // 지시문이 없는 본문은 손대지 않음(오탐 0)
  const plain = ns.blocks.filter((b: any) => b.type === 'para' && !ns.notes.some((n: any) => n.block_seq === b.seq));
  assert.ok(plain.length >= 2); assert.ok(plain.every((b: any) => !b.edited));
});

test('S-01: 이미 판정한 문장은 다시 변환해도 판정대로 (본문 유지·처리 완료)', async () => {
  const r: any = await Hwpx.convert(await manuscript(), { chapterId: 'ch02' });
  const ns: any = NoteSplit.apply(toRows(r.blocks), { [NOTE_SURE]: '본문 유지', [NOTE_DOUBT]: '처리 완료' });
  assert.equal(ns.notes.length, 0);                                   // 새로 판정할 것 없음
  const texts = ns.blocks.map((b: any) => b.text);
  assert.ok(texts.includes(`핵은 세포의 조절 중심이다. ${NOTE_SURE}`)); // 본문 유지
  assert.ok(!texts.includes(NOTE_DOUBT));                             // 처리 완료 = 뺌
});

test('저장 행의 블록 종류는 모두 DB 허용 목록 안(structured_blocks_type_check)', async () => {
  const r: any = await Hwpx.convert(await manuscript(), { chapterId: 'ch02' });
  assert.deepEqual(badTypes(NoteSplit.apply(toRows(r.blocks), {}).blocks), []);
});
