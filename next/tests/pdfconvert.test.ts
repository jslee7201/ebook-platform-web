import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PdfConvert } from '../lib/engine/pdfconvert.js';

// 가짜 pdf.js 문서: 쪽마다 [글자, x, y(위에서부터), 너비, 크기]
type It = [string, number, number, number, number];
const W = 430.8, H = 639;
const fakePdf = (pages: It[][]) => ({
  numPages: pages.length,
  getPage: async (n: number) => ({
    getViewport: () => ({ width: W, height: H }),
    getTextContent: async () => ({ items: pages[n - 1].map(([str, x, y, w, size]) => ({ str, width: w, height: size, transform: [size, 0, 0, size, x, H - y] })) }),
  }),
});
const texts = (bs: { type: string; text: string }[]) => bs.map(b => `${b.type}:${b.text}`);

// 『뇌졸중』 원고 13~14쪽을 줄인 것(글자 위치는 pdf.js로 잰 실제 값)
const body = (t: string, y: number, x = 73.8, w = 292): It => [t, x, y, w, 10.5];
const page13: It[] = [
  body('앞 문단 첫 줄은 단 폭을 가득 채운 긴 줄이고 문장이 이어진다 계속', 340),
  body('이어지는 둘째 줄도 길게 단 끝까지 차 있으며 아직 문장이 끝나지 않고', 359.5),
  body('셋째 줄 역시 길게 이어지는데 신경외과 교수가 이미 병원으로 달려오고', 437.9),
  body('있었다.', 457.4, 73.8, 34),
  ['§', 107.7, 452.4, 6.1, 6.1],                       // 본문 위첨자 각주 기호(줄보다 살짝 위)
  ['*', 51.1, 494.6, 2.3, 4.9],                        // 각주 1 기호
  ['콩팥에 물혹이 여러 개 생기는 유전 질환. 뇌동맥류가 함께 생길 위험이 높은 것으로 알려져 있다.', 53.4, 498.8, 330, 8.5],
  ['§', 51.1, 563.1, 4.9, 4.9],                        // 각주 2 기호
  ['뇌혈관 시술은 병원에 따라 신경과, 신경외과, 영상의학과 전문의가 팀을 이루거나 역할을 나누어', 56, 567.3, 331.4, 8.5],
  ['맡는다.', 51.1, 579.8, 25.8, 8.5],                 // 각주 2 둘째 줄
];
const page14: It[] = [
  ['⎋', 73.8, 67.2, 8, 10.5], ['연휴가 끝난 뒤', 86.5, 67.2, 70, 10.5],   // 장면 머리(문장 끝 없음)
  body('세 사람은 모두 고비를 넘겼다. 오후의 55세 남자는 혈압을 다스리는 동안 출혈이', 100),
  body('더 커지지 않았고, 그 뒤의 일은 다음 장에서 이어진다.', 119.5, 73.8, 200),
];

test('본문 위첨자 각주 기호(§·*·†·‡)는 줄에 붙고 문단을 끊지 않음', async () => {
  const { blocks } = await PdfConvert.convert(fakePdf([page13, page14]));
  const para = blocks.find(b => b.text.includes('달려오고'))!;
  assert.match(para.text, /달려오고 있었다\.§$/);
  assert.ok(!blocks.some(b => b.text.trim() === '§' || b.text.trim() === '*'), texts(blocks).join('\n'));
});

test('쪽 아래 각주는 기호로 시작하는 작은 글씨 블록 하나씩(둘째 줄까지)', async () => {
  const { blocks } = await PdfConvert.convert(fakePdf([page13, page14]));
  const fn = blocks.filter(b => b.page === 1 && /^[*§]/.test(b.text));
  assert.deepEqual(fn.map(b => b.type), ['label', 'label'], texts(blocks).join('\n'));
  assert.match(fn[0].text, /^\*콩팥에 .* 알려져 있다\.$/);
  assert.match(fn[1].text, /^§뇌혈관 시술은 .* 역할을 나누어 맡는다\.$/);
});

test('쪽을 넘는 문단 잇기는 본문끼리만: 각주에 다음 쪽 첫 줄이 붙지 않음', async () => {
  const { blocks } = await PdfConvert.convert(fakePdf([page13, page14]));
  assert.ok(!blocks.some(b => /나누어.*연휴가/.test(b.text)), texts(blocks).join('\n'));
  const p2 = blocks.filter(b => b.page === 2);
  assert.equal(p2[0].text, '⎋ 연휴가 끝난 뒤');
});

test('쪽을 넘는 본문 문단은 그대로 이어짐(각주가 사이에 있어도)', async () => {
  const p1: It[] = [
    body('첫 문단은 단 끝까지 가득 찬 긴 줄로 시작해서 다음 쪽까지 이어지는데', 400),
    body('마지막 줄도 단 끝까지 차 있고 문장이 아직 끝나지 않은 채로 넘어가며', 419.5),
    ['*', 51.1, 494.6, 2.3, 4.9], ['쪽 아래 각주 한 줄.', 53.4, 498.8, 80, 8.5],
  ];
  const p2: It[] = [body('다음 쪽 첫 줄에서 문장이 끝난다.', 67.2, 73.8, 150)];
  const { blocks } = await PdfConvert.convert(fakePdf([p1, p2]));
  const a = blocks.find(b => b.text.startsWith('첫 문단'))!;
  assert.match(a.text, /넘어가며 다음 쪽 첫 줄에서 문장이 끝난다\.$/);
  assert.ok(blocks.some(b => b.type === 'label' && b.text === '*쪽 아래 각주 한 줄.'), texts(blocks).join('\n'));
});
