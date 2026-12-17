import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyPdf, isPdfName, PDF_TYPES, type PdfBlock, type BlockPatch } from '../lib/pdfstructure.ts';

const b = (seq: number, page: number | null, type: string, text: string, extra: Partial<PdfBlock> = {}): PdfBlock =>
  ({ seq, page, type, text, infer_rule: null, infer_confidence: null, confirmed_at: null, meta: null, ...extra });
const find = (ps: BlockPatch[], seq: number) => ps.find((p) => p.seq === seq);
function apply(blocks: PdfBlock[], ps: BlockPatch[]): PdfBlock[] {
  return blocks.map((x) => {
    const p = find(ps, x.seq);
    return p ? { ...x, type: p.type, text: p.text ?? x.text, infer_rule: p.infer_rule, infer_confidence: p.infer_confidence, meta: p.meta } : x;
  });
}

test('isPdfName·PDF_TYPES', () => {
  assert.equal(isPdfName('a.PDF'), true);
  assert.equal(isPdfName('a.docx'), false);
  assert.equal(PDF_TYPES.part, '부');
});

test('부 제목 둘째 줄 합치기', () => {
  const ps = classifyPdf([b(1, 8, 'heading', '1부'), b(2, 8, 'heading', '뇌졸중은 왜 생기고, 어떻게 나타나는가')]);
  assert.equal(find(ps, 1)?.type, 'part');
  assert.equal(find(ps, 1)?.text, '1부 뇌졸중은 왜 생기고, 어떻게 나타나는가');
  assert.equal(find(ps, 1)?.infer_confidence, '높음');
  assert.equal(find(ps, 2)?.type, 'skip');
  assert.equal(find(ps, 2)?.infer_rule, 'PDF: 부 제목 둘째 줄');
  assert.equal(find(ps, 2)?.infer_confidence, '높음');
  assert.equal(find(ps, 1)?.meta.orig, 'heading');
});
test("'2 부'는 part, 다른 쪽·장 제목은 합치지 않음", () => {
  assert.equal(find(classifyPdf([b(1, 3, 'heading', '2 부')]), 1)?.type, 'part');
  const diff = classifyPdf([b(1, 8, 'heading', '1부'), b(2, 9, 'heading', '둘째 줄')]);
  assert.equal(find(diff, 1)?.text, undefined);
  assert.equal(find(diff, 2)?.type, 'h2');
  const ch = classifyPdf([b(1, 8, 'heading', '1부'), b(2, 8, 'heading', '1장. 두 가지')]);
  assert.equal(find(ch, 1)?.text, undefined);
  assert.equal(find(ch, 2)?.type, 'h1');
});
test('장·장면 구분·소제목', () => {
  const ps = classifyPdf([
    b(1, 9, 'heading', '1장. 두 가지 뇌졸중, 막힌 것과 터진 것'), b(2, 9, 'heading', '12장. 두 번째 골든타임'),
    b(3, 14, 'heading', '· · ·'), b(4, 14, 'heading', '* * *'), b(5, 14, 'heading', '***'), b(6, 14, 'heading', '—'),
    b(7, 20, 'heading', '얼마나 좋아지는가'),
  ]);
  for (const s of [1, 2]) assert.deepEqual([find(ps, s)?.type, find(ps, s)?.infer_confidence], ['h1', '높음']);
  for (const s of [3, 4, 5, 6]) assert.deepEqual([find(ps, s)?.type, find(ps, s)?.infer_confidence], ['break', '높음']);
  assert.deepEqual([find(ps, 7)?.type, find(ps, 7)?.infer_confidence], ['h2', '중간']);
});
test('책 제목·목차·목차 쪽·추천의 글', () => {
  const bl = [
    b(1, 1, 'heading', '뇌졸중의 밤과 아침'), b(2, 1, 'heading', '목차'),
    b(3, 1, 'para', '추천의 글 ........ 3'), b(4, 2, 'para', '1부 ........ 8'), b(5, 3, 'heading', '추천의 글'),
    b(6, 3, 'para', '본문입니다'),
  ];
  const ps = classifyPdf(bl);
  assert.deepEqual([find(ps, 1)?.type, find(ps, 1)?.infer_confidence], ['skip', '중간']);
  assert.deepEqual([find(ps, 2)?.type, find(ps, 2)?.infer_confidence], ['skip', '중간']);
  for (const s of [3, 4]) assert.deepEqual([find(ps, s)?.type, find(ps, s)?.infer_rule, find(ps, s)?.infer_confidence], ['skip', 'PDF: 목차 쪽', '높음']);
  assert.deepEqual([find(ps, 5)?.type, find(ps, 5)?.infer_confidence], ['h1', '중간']);
  assert.equal(find(ps, 6), undefined);
});
test('번호 없는 장', () => {
  const ps = classifyPdf(['프롤로그', '에필로그', '참고문헌', '연구 이야기 2. 세 글자'].map((t, i) => b(i + 1, 5 + i, 'heading', t)));
  for (let s = 1; s <= 4; s++) assert.deepEqual([find(ps, s)?.type, find(ps, s)?.infer_confidence], ['h1', '중간']);
});
test('본문 para는 결과에 없음', () => {
  assert.deepEqual(classifyPdf([b(1, 5, 'para', '본문'), b(2, 5, 'list', '- 항목')]), []);
});
test('멱등: 적용 후 다시 돌리면 []', () => {
  const bl = [
    b(1, 1, 'heading', '뇌졸중의 밤과 아침'), b(2, 1, 'heading', '목차'), b(3, 2, 'para', '목차 줄'),
    b(4, 3, 'heading', '추천의 글'), b(5, 8, 'heading', '1부'), b(6, 8, 'heading', '둘째 줄'),
    b(7, 9, 'heading', '1장. 가'), b(8, 14, 'heading', '· · ·'), b(9, 15, 'heading', '소제목'),
  ];
  const once = apply(bl, classifyPdf(bl));
  assert.deepEqual(classifyPdf(once), []);
});
test('사람이 고친 블록은 그대로', () => {
  const ps = classifyPdf([b(1, 9, 'h1', '직접 고침', { confirmed_at: '2026-12-17T00:00:00Z' }),
    b(2, 9, 'heading', '1장. 가', { confirmed_at: '2026-12-17T00:00:00Z' })]);
  assert.deepEqual(ps, []);
});
test('meta 병합: 기존 meta 유지, orig 추가', () => {
  const ps = classifyPdf([b(1, 5, 'heading', '소제목', { meta: { bbox: [1, 2] } })]);
  assert.deepEqual(ps[0].meta, { bbox: [1, 2], orig: 'heading' });
});
