import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridOf, gridRows } from '../lib/engine/tablegrid.js';
import { PkgBuild } from '../lib/engine/pkgbuild.js';

const c = (r: number, col: number, t: string, cs = 1, rs = 1) => ({ r, c: col, t, cs, rs });
// 가상 표: '묶음'이 두 줄을, '홀로'가 두 칸을 차지
const cells = [c(1, 0, '갈래'), c(1, 1, '종류'), c(1, 2, '설명'), c(2, 0, '묶음', 1, 2), c(2, 1, '가'), c(2, 2, '첫 줄\n둘째 줄'), c(3, 1, '나'), c(3, 2, '설명 나'), c(4, 0, '홀로', 2), c(4, 2, '설명 다'), c(5, 0, '†각주 줄', 3)];
const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const build = (blocks: unknown[]) => PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters: [{ id: 'S1', no: 1, label: 'x', blocks: [{ seq: 1, type: 'h1', text: '장' }, ...blocks] }], figures: [], videos: [], qrBase: '' } as never);
const html = (meta: unknown) => build([{ seq: 2, type: 'table', text: '', meta }]).chapters[0].blocks.map((b: { html: string }) => b.html).join('').replaceAll(' style="break-after:avoid"', '');   // 붙임 표시는 tablekeep.test.ts에서 확인

test('합친 칸의 위치대로 표를 되살림(시작 줄 번호가 0이 아니어도)', () => {
  const g = gridOf(cells)!;
  assert.deepEqual(g.map(r => r.map(x => ('hid' in x ? 1 : 0)).join('')), ['000', '000', '100', '010', '011']);
  assert.deepEqual(gridRows(g)[2], ['', '나', '설명 나']);
  assert.deepEqual(gridRows(g)[1], ['묶음', '가', '첫 줄 둘째 줄']);
});

test('합친 칸도 칸 안 줄바꿈도 없거나 위치가 이상하면 grid를 만들지 않음', () => {
  assert.equal(gridOf([c(0, 0, '가'), c(0, 1, '나')]), null);
  assert.equal(gridOf([{ ...c(0, 0, '가', 2), c: NaN }]), null);
  assert.equal(gridOf([]), null);
});

test('조판: 합친 칸은 rowspan·colspan, 칸 안 줄바꿈은 br', () => {
  const g = gridOf(cells)!, r = gridRows(g), h = html({ grid: g, head: r[0], rows: r.slice(1) });
  assert.ok(h.includes('<tr><td rowspan="2">묶음</td><td>가</td><td>첫 줄<br/>둘째 줄</td></tr><tr><td>나</td><td>설명 나</td></tr>'), h);
  assert.ok(h.includes('<tr><td colspan="2">홀로</td><td>설명 다</td></tr><tr><td colspan="3">†각주 줄</td></tr>'), h);
});

test('조판: 두 줄에 걸친 머리줄은 모두 thead에', () => {
  const g = gridOf([c(0, 0, '갑', 1, 2), c(0, 1, '을', 2), c(1, 1, '을1'), c(1, 2, '을2'), c(2, 0, '1'), c(2, 1, '2'), c(2, 2, '3')])!;
  assert.ok(html({ grid: g, head: [], rows: [] }).includes('<thead><tr><th rowspan="2">갑</th><th colspan="2">을</th></tr><tr><th>을1</th><th>을2</th></tr></thead><tbody><tr><td>1</td>'));
});

test('조판: 위치 정보가 없어도 한 칸짜리 줄과 묶음 제목 줄은 표 너비로', () => {
  const h = html({ head: ['a', 'b', 'c'], rows: [['묶음 제목', '', ''], ['1', '2', ''], ['†각주']] });
  assert.ok(h.includes('<tr><td colspan="3">묶음 제목</td></tr><tr><td>1</td><td>2</td><td></td></tr></tbody><tbody><tr><td colspan="3">†각주</td></tr>'), h);
  assert.ok(html({ head: ['a', 'b'], rows: [['값 없음', '']] }).includes('<td>값 없음</td><td></td>'));   // 두 칸 표의 빈 값은 그대로
});

test('조판: 칸 수가 모자라 자리를 알 수 없는 표를 알려 줌', () => {
  const p = build([{ seq: 2, type: 'table', text: '', meta: { no: '2.2', head: ['a', 'b', 'c'], rows: [['1', '2']] } }, { seq: 3, type: 'table', text: '', meta: { no: '2.3', head: ['a', 'b', 'c'], rows: [['1', '2', '3'], ['†각주']] } }]);
  assert.deepEqual(p.uneven_tables, ['2.2']);
});

test('목록: 글에 번호가 있는 참고문헌은 점을 찍지 않음', () => {
  const L = (...t: string[]) => { const p = build(t.map((text, i) => ({ seq: i + 2, type: 'list', text }))); return { h: p.chapters[0].blocks[0].html, css: p.css as string }; };
  const n = L('1. 가 문헌', '2. 나 문헌');
  assert.ok(n.h.startsWith('<ul class="blist numbered'), n.h);
  assert.ok(/ul\.blist\.numbered\{[^}]*list-style:none/.test(n.css));
  const m = L('1. 가', '번호 없음');
  assert.ok(m.h.startsWith('<ul class="blist">')); assert.ok(!m.css.includes('numbered'));
  assert.ok(L('10 mg 투여', '20 mg 투여').h.startsWith('<ul class="blist">'));
});
