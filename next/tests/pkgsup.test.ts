import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PkgBuild } from '../lib/engine/pkgbuild.js';
import { spreadCss, packageLang } from '../lib/output.ts';

const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const pkg = (...bl: { type: string; text?: string; meta?: unknown }[]) => PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters: [{ id: 'S1', no: 1, label: 'x', blocks: [{ seq: 0, type: 'h1', text: '장' }, ...bl.map((b, i) => ({ seq: i + 1, text: '', ...b }))] }], figures: [], videos: [], qrBase: '' } as never);
const html = (...bl: Parameters<typeof pkg>) => pkg(...bl).chapters[0].blocks.map((b: { html: string }) => b.html).join('');
const para = (text: string) => html({ type: 'para', text });

test('문장 끝 인용 번호는 위 글자', () => {
  assert.ok(para('층으로 나뉜다.13 다음 문장').includes('나뉜다.<sup>13</sup> 다음'));
  assert.ok(para('알려져 있다.5-10').includes('있다.<sup>5-10</sup></p>'));
  assert.ok(para('보고했다.8,9 그리고').includes('<sup>8,9</sup> 그리고'));
  assert.ok(para('(그림 1.4).6 이어서').includes(').<sup>6</sup> 이어서'));
  assert.ok(para('“그렇다.”라 했다. "맞다".3 끝').includes('.<sup>3</sup> 끝'));
  assert.ok(para('<b>중요하다</b>.7 끝').includes('</b>.<sup>7</sup> 끝'));
});

test('소수·그림 번호·목록 번호·연도는 그대로', () => {
  for (const t of ['평균 2.3 cm 아래', '표 1.1 참고', '후방 3.8~6.0 cm', '한다.1) 첫째', '끝났다.2020년에', 'Vol.2 and No.5 here', 'word.5 next'])
    assert.ok(!para(t).includes('<sup>'), t);
});

test('단위 뒤 숫자(제곱·인용)는 위 글자', () => {
  assert.ok(para('300 fibers/mm2 범위').includes('/mm<sup>2</sup> 범위'));
  assert.ok(para('400 μm2 미만').includes('μm<sup>2</sup> 미만'));
  assert.ok(para('25 kg/m2 이상').includes('/m<sup>2</sup> 이상'));
  assert.ok(!para('comm2 item').includes('<sup>'));
});

test('참고문헌 목록은 손대지 않고, 쓰지 않는 책의 스타일도 그대로', () => {
  assert.ok(!html({ type: 'list', text: '1. 가나다.12' }).includes('<sup>'));
  assert.ok(html({ type: 'list', text: '항목이다.12' }).includes('<sup>12</sup>'));
  assert.ok(!pkg({ type: 'para', text: '인용 없음.' }).css.includes('sup{'));
  assert.ok(pkg({ type: 'para', text: '인용 있다.1' }).css.includes('sup{'));
});

test('표 칸: 이름표로 시작하는 칸은 이름표마다 줄을 바꿈', () => {
  const h = html({ type: 'table', meta: { head: ['가', '나'], rows: [['O: 위쪽 뼈 I: 아래 피부', '길이: 42 ± 2.5 mm15 남: 37 mm13 여: 38 mm13'], ['설명 A: 본문', '비율 1: 2']] } });
  assert.ok(h.includes('<td>O: 위쪽 뼈<br/>I: 아래 피부</td>'), h);
  assert.ok(h.replace(/<\/?span[^>]*>/g, '').includes('길이: 42 ± 2.5 mm<sup>15</sup><br/>남: 37 mm<sup>13</sup><br/>여:'), h);
  assert.ok(h.includes('<td>설명 A: 본문</td><td>비율 1: 2</td>'), h);
});
test('표 칸: 이미 줄이 나뉜 칸은 그대로', () => {
  const h = html({ type: 'table', meta: { head: ['가'], rows: [['O: 가\nI: 나 K: 다', 'x']] } });
  assert.ok(h.includes('O: 가<br/>I: 나 K: 다'), h);
});

test('펼침면 축소는 zoom을 쓰지 않음(줄 높이가 반올림되어 쪽 끝 문단이 가려짐)', () => {
  const c = spreadCss(0.32, [3], 10000);
  assert.ok(!/zoom:/.test(c)); assert.ok(c.includes('transform:scale(0.320)')); assert.ok(c.includes('margin-bottom:-6800px'));
  assert.ok(c.includes('[data-page-number="3"]{outline'));
  assert.ok(!spreadCss(1, [], 100).includes('transform'));
});

test('패키지 언어: 책 정보, 없으면 제목의 한글로', () => {
  assert.equal(packageLang({ language: 'ko', title: 'X' }), 'ko');
  assert.equal(packageLang({ language: 'en', title: '가' }), 'en');
  assert.equal(packageLang({ language: null, title: '가나' }), 'ko');
  assert.equal(packageLang({ title: 'Book' }), 'en');
});
test('위첨자 글자로 적힌 번호도 <sup>으로', () => {
  const h = html({ type: 'table', meta: { head: ['가', '나'], rows: [['가상 부위²⁰', '넓이 3 cm²']] } });
  assert.ok(h.includes('가상 부위<sup>20</sup></td>') && h.includes('3 cm<sup>2</sup>'), h);
});
