// 통합: DOCX 원고(영문) → 구조 추정 → 편집 지시문 분리 → 조판 원고 패키지(그림 대장·영상 QR) → 학습서 조판 HTML(S-03)
//       → 편집자 수동 배치(S-04: 한 블록씩 옮기기·고정·고정 다시 적용) → 그림-인용 쪽 판정
// 화면: app/structure(변환), app/layout(패키지 만들기·조판·수동 배치). Paged.js 쪽 나누기는 브라우저 전용이라
// 쪽 측정값은 만든 값으로 넣고, 그 앞뒤의 순수 계산을 실제 모듈로 잇습니다.
import './helpers/dom.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDocx, dp, dtbl } from './helpers/fixtures.ts';
import { Docx } from '../../lib/engine/docx.js';
import { NoteSplit } from '../../lib/engine/notesplit.js';
import { PkgBuild } from '../../lib/engine/pkgbuild.js';
import { LayoutEngine } from '../../lib/engine/layoutengine.js';
import { badTypes } from '../../lib/blockrows.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DIRECTIVE = 'Please enlarge the photo on this page.';

const manuscript = () => makeDocx([
  dp('Title: Passing the Torch', { bold: true }),
  dp('I. Early Years', { bold: true }),
  dp('The clinic opened in 1950, as shown in Figure 1.', { footnote: 1 }),
  dp(DIRECTIVE),
  dp('Training', { style: 'Heading2' }),
  dp('Residents rotated through wards.', { list: true }),
  dp('Faculty met weekly.', { list: true }),
  dp('Watch Video 1 for the tour. Figure 2 shows the ward.'),
  dtbl([['Table 1. Staff'], ['Year', 'Staff'], ['1950', '12']]),
  dp('Legacy', { bold: true }),
  dp('The end.'),
], { 1: 'Archive record, 1950.' });

// Structure.tsx가 저장하는 행 모양(표·상자 내용은 meta에)
const toRows = (blocks: any[]) => blocks.map(b => ({
  seq: b.seq, type: b.type, text: b.text ?? (b.type === 'table' ? `Table ${b.no} ${b.caption}` : ''),
  meta: { id: b.id, no: b.no || null, caption: b.caption ?? null, head: b.head || null, rows: b.rows || null },
  infer_rule: b.infer?.rule || null, infer_confidence: b.infer?.confidence || null,
}));

const TEMPLATE = {
  imprint: 'Test Imprint', layout: { memo: 'outer', size: 'b5' },
  sizes: { b5: { w: 182, h: 257, m: [20, 16, 20, 18] } }, page_css: { b5: '@page{size:182mm 257mm}' },
  css: '.book{}', font_link: '',
};
const FIGURES = [
  { no: 'S1-F1', caption: 'The clinic', source_files: ['f1.png'] },
  { no: 'S1-F2', caption: 'The ward', source_files: ['f2.png'] },
  { no: 'S1-F3', caption: 'Never cited', source_files: ['f3.png'] },
];
const VIDEOS = [{ code: 'P1-S1-V1', section: 'Section 1', label: 'Video 1', title: 'Clinic tour', description: 'A walk through the clinic.', duration_sec: 95 }];

async function pipeline() {
  const conv: any = await Docx.convert(await manuscript(), { chapterId: 'c1' });
  const ns: any = NoteSplit.apply(toRows(conv.blocks), {});
  const pkg: any = PkgBuild.build({ template: TEMPLATE, book: { title: 'Passing the Torch' }, lang: 'en', chapters: [{ id: 'c1', blocks: ns.blocks }], figures: FIGURES, videos: VIDEOS, qrBase: 'https://example.test/qr/', layout: TEMPLATE.layout });
  return { conv, ns, pkg, ch: pkg.chapters[0] };
}

test('DOCX 구조 추정: 첫 굵은 문단=절 제목, 번호 굵은 문단·Heading 스타일=중제목, 각주는 참고문헌으로', async () => {
  const { conv } = await pipeline();
  const heads = conv.blocks.filter((b: any) => /^h\d$/.test(b.type)).map((b: any) => [b.type, b.text, b.infer.confidence]);
  assert.deepEqual(heads, [['h1', 'Passing the Torch', '높음'], ['h2', 'I. Early Years', '높음'], ['h2', 'Training', '스타일'], ['h2', 'Legacy', '중간']]);
  assert.equal(conv.blocks.find((b: any) => b.type === 'para').text, 'The clinic opened in 1950, as shown in Figure 1.[1]');
  assert.deepEqual(conv.blocks.filter((b: any) => b.type === 'ref').map((b: any) => b.text), ['[1] Archive record, 1950.']);
  assert.equal(conv.stats.footnotes, 1);
});

test('S-01(영문): 작업 지시는 본문에서 빠져 패키지(인쇄 원고)에 들어가지 않는다', async () => {
  const { ns, pkg } = await pipeline();
  assert.deepEqual(ns.notes.map((n: any) => [n.note_text, n.level, n.status]), [[DIRECTIVE, '확실', '지시문(할 일)']]);
  assert.deepEqual(badTypes(ns.blocks), []);
  const html = pkg.chapters.flatMap((c: any) => c.blocks.map((b: any) => b.html)).join('');
  assert.ok(!html.includes('enlarge the photo'));
});

test('패키지: 그림은 처음 인용한 문단 바로 뒤, 인용 없는 그림은 장 끝, 영상은 QR 상자로', async () => {
  const { pkg, ch } = await pipeline();
  assert.equal(pkg.format, 'ebook-layout-package/1');
  assert.equal(ch.title, 'Passing the Torch');
  const seq = ch.blocks.map((b: any) => b.fig || (b.html.includes('box video') ? 'VIDEO' : b.tag));
  assert.deepEqual(seq, ['h2', 'p', 'S1-F1', 'h2', 'ul', 'p', 'S1-F2', 'VIDEO', 'div', 'h2', 'p', 'p', 'S1-F3']);
  const video = ch.blocks.find((b: any) => b.html.includes('box video')).html;
  assert.match(video, /src="https:\/\/example\.test\/qr\/P1-S1-V1\.png"/);
  assert.match(video, /Running time 1:35/);
  const table = ch.blocks.find((b: any) => b.tag === 'div').html;   // 표 내용은 meta에서
  assert.match(table, /<th>Year<\/th><th>Staff<\/th>.*<td>1950<\/td><td>12<\/td>/);
  assert.deepEqual(pkg.figure_files, ['f1.png', 'f2.png', 'f3.png']);
  assert.deepEqual(pkg.unplaced_figures, []);
});

test('S-03: 학습서(메모 칸) 조판 HTML은 펼침면 바깥쪽 메모 칸을 두고, 참고문헌은 메모 칸 없이', async () => {
  const { pkg } = await pipeline();
  const images = { 'f1.png': { w: 800, h: 600, url: 'blob:f1' }, 'f2.png': { w: 600, h: 800, url: 'blob:f2' } };
  const memo = LayoutEngine.buildHtml(pkg, { size: 'b5', memo: 'outer', images });
  assert.match(memo, /<main class="book memo">/);
  assert.match(memo, /@page :right\{margin:20mm \d+mm 20mm 18mm;@right-top\{content:'MEMO'/);
  assert.match(memo, /@page :left\{margin:20mm 18mm 20mm \d+mm;@left-top\{content:'MEMO'/);
  assert.match(memo, /\.refs-head,ol\.refs\{page:refs\}/);
  // 그림 인용 뒤에 측정 표식, 실제 그림 주소·크기
  assert.match(memo, /Figure 1<span class="qc" data-f="S1-F1"><\/span>/);
  assert.match(memo, /src="blob:f1" width="800" height="600"/);
  // 그림 파일이 없으면 빈 그림 대신 표시(편집자가 원본을 올려야 함)
  assert.match(memo, /alt-missing="f3.png"/);
  // 측정 모드에서는 같은 비율의 빈 그림으로(빠른 쪽 나누기)
  assert.match(LayoutEngine.buildHtml(pkg, { size: 'b5', memo: 'outer', images, measure: true }), /data:image\/svg\+xml,[^"]*width='800' height='600'/);
  // 일반 단행본은 메모 칸 없음
  const plain = LayoutEngine.buildHtml(pkg, { size: 'b5', memo: 'none', images });
  assert.ok(!plain.includes("content:'MEMO'"));
  assert.match(plain, /<main class="book ">/);
});

test('S-04: 그림을 한 블록씩 옮기고(제목을 넘으면 알림) 고정한 자리는 다음 계산에도 지켜진다', async () => {
  const { pkg, ch } = await pipeline();
  const idx = (no: string, order: number[]) => order.findIndex(i => ch.blocks[i].fig === no);
  const base = ch.blocks.map((_: unknown, i: number) => i);

  // 그림 1을 뒤로 한 칸: 다음 제목(Training) 뒤로 넘어감 → 넘은 제목 알림
  const r1 = LayoutEngine.nudge({}, ch, 'S1-F1', +1);
  assert.equal(r1.crossed, 'h2');
  assert.equal(ch.blocks[r1.st.order.c1[idx('S1-F1', r1.st.order.c1) - 1]].tag, 'h2');

  // 지금 자리를 고정값으로(어느 블록 뒤인지 + 크기)
  const st = { ...r1.st, sizeCls: { 'S1-F1': 'fs1' } };
  const pin = LayoutEngine.pinOf(st, ch, 'S1-F1');
  assert.equal(ch.blocks[pin.after].tag, 'h2'); assert.equal(pin.size, 'fs1');

  // 자동 계산이 기본 순서로 다시 시작해도 고정을 적용하면 같은 자리
  const re = LayoutEngine.applyPin(base, ch, 'S1-F1', pin);
  assert.deepEqual(re, r1.st.order.c1);
  // 고정 크기는 그림 class로 HTML에 반영
  const html = LayoutEngine.buildHtml(pkg, { size: 'b5', memo: 'outer', images: {} }, { order: { c1: re }, sizeCls: { 'S1-F1': 'fs1' } });
  assert.match(html, /<figure id="fig-S1-F1" class="fs1 wide">/);

  // 맨 앞에서 더 앞으로는 못 감(그대로)
  const first = LayoutEngine.nudge({ order: { c1: [base[2], ...base.filter((i: number) => i !== 2)] } }, ch, 'S1-F1', -1);
  assert.equal(first.crossed, null);
});

test('S-03 판정: 그림-인용 같은 쪽·같은 펼침면·떨어짐·인용 없음, 앞쪽 아래 빈칸이 크면 감점', () => {
  // 쪽 번호는 0부터. 0쪽은 첫 오른쪽 쪽(혼자), 1·2쪽이 한 펼침면
  const m = { F: { a: [1, 100], b: [2, 100], c: [3, 5], d: [4, 100] }, C: { a: 1, b: 1, c: 1 }, gaps: [0, 0, 50, 0] } as any;
  const score = (no: string) => LayoutEngine.scoreFig(no, m) as [number, any];
  const [sa, ia] = score('a'); assert.equal(ia.same, '같은 쪽'); assert.equal(sa, 0);
  const [sb, ib] = score('b'); assert.equal(ib.same, '같은 펼침면'); assert.equal(sb, 1);
  const [sc, ic] = score('c'); assert.equal(ic.same, '떨어짐'); assert.equal(ic.gap_before_mm, 50); assert.ok(sc > 12);
  const [, id] = score('d'); assert.equal(id.same, '인용 없음');
  assert.equal(LayoutEngine.scoreFig('없는 그림', m)[0], 999);
});
