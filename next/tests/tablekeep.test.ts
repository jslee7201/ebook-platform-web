import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PkgBuild } from '../lib/engine/pkgbuild.js';

const html = (meta: object) => {
  const p = PkgBuild.build({ template: { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' }, book: { title: 'T' }, lang: 'ko',
    chapters: [{ id: 'S1', filename: 'a', blocks: [{ seq: 0, type: 'h1', text: '장' }, { seq: 1, type: 'table', text: '', meta }] }], figures: [], videos: [], qrBase: '' } as never);
  return p.chapters[0].blocks.find((b: { html: string }) => b.html.includes('tbl-wrap'))!.html as string;
};
const K = ' style="break-after:avoid"';

test('표 제목과 머리줄은 첫 줄과 붙어 다님', () => {
  const h = html({ no: '1', caption: '가상', head: ['갑', '을'], rows: [['1', '2'], ['3', '4']] });
  assert.ok(h.includes(`<div class="tbl-cap"${K}>`) && h.includes(`<thead${K}><tr${K}><th>갑</th>`), h);
  assert.ok(h.includes('<tbody><tr><td>1</td><td>2</td></tr><tr><td>3</td>'), h);   // 보통 줄은 그대로
});
const A = '<tbody style="break-inside:avoid">';
test('묶음 제목 줄은 다음 줄과 나뉘지 않는 묶음에, 마지막 줄이면 그대로', () => {
  const h = html({ head: ['갑', '을'], rows: [['0', '0'], ['묶음'], ['1', '2'], ['3', '4'], ['끝']] });
  assert.ok(h.includes(`<tbody><tr><td>0</td><td>0</td></tr></tbody>${A}<tr${K}><td colspan="2">묶음</td></tr><tr><td>1</td><td>2</td></tr></tbody><tbody><tr><td>3</td>`), h);
  assert.ok(h.endsWith('<tr><td colspan="2">끝</td></tr></tbody></table></div>'), h);
});
test('묶음 제목이 잇달아 오면 첫 줄까지 모두 함께', () => {
  const h = html({ head: ['갑', '을'], rows: [['큰 묶음'], ['작은 묶음'], ['1', '2'], ['3', '4']] });
  assert.ok(h.includes(`${A}<tr${K}><td colspan="2">큰 묶음</td></tr><tr${K}><td colspan="2">작은 묶음</td></tr><tr><td>1</td><td>2</td></tr></tbody><tbody><tr><td>3</td>`), h);
});
test('여러 줄에 걸친 칸은 묶음 경계에서 잘리지 않음', () => {
  const c = (t: string, cs = 1, rs = 1) => ({ t, cs, rs }), hid = { hid: true, t: '' };
  const h = html({ grid: [[c('갑'), c('을')], [c('묶음', 2), hid], [c('가', 1, 2), c('1')], [hid, c('2')], [c('나'), c('3')]], head: [], rows: [] });
  assert.ok(h.includes('<td rowspan="2">가</td><td>1</td></tr><tr><td>2</td></tr></tbody><tbody><tr><td>나</td>'), h);
});
test('합친 칸이 한 줄에 여럿이면 묶음 제목이 아님', () => {
  const c = (t: string, cs = 1) => ({ t, cs, rs: 1 });
  const h = html({ grid: [[c('갑'), c('을'), c('병')], [c('가', 2), { hid: true, t: '' }, c('나')], [c('1'), c('2'), c('3')]], head: [], rows: [] });
  assert.ok(h.includes('<tbody><tr><td colspan="2">가</td><td>나</td></tr>'), h);
});
test('이름표가 붙은 짧은 수치는 한 줄로 묶음(칸이 눌려 꺾이지 않게)', () => {
  const h = html({ head: ['갑', '을'], rows: [['설명 글', '길이: 12.3 ± 4.5 mm 남: 6 ± 1 mm2'], ['O: 가상 부위', '길이: 12 mm이고 이 줄은 설명이 길게 이어져 한 줄에 넣을 수 없음']] });
  assert.ok(h.includes('<td><span class="nw">길이: 12.3 ± 4.5 mm</span><br/><span class="nw">남: 6 ± 1 mm<sup>2</sup></span></td>'), h);
  assert.ok(h.includes('<td>O: 가상 부위</td><td>길이: 12 mm이고'), h);   // 숫자 없는 줄·긴 줄은 그대로
});
