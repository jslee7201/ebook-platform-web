import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PkgBuild } from '../lib/engine/pkgbuild.js';

// 한글(HWPX) 원고 모양의 가상 블록으로 패키지 만들기
const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const B = (seq: number, type: string, text: string, meta: unknown = null) => ({ seq, type, text, meta });
const build = (blocks: unknown[], figures: unknown[] = [], no = 2) => PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters: [{ id: 'S' + no, no, label: 'x', blocks }], figures, videos: [], qrBase: '' } as never);
const htmls = (blocks: unknown[], figures?: unknown[]) => build(blocks, figures).chapters[0].blocks.map((b: { html: string }) => b.html) as string[];

test('굵은 글씨 표시는 굵게, 다른 꺾쇠는 글자 그대로', () => {
  assert.equal(htmls([B(1, 'para', '가상 <b>용어(term)</b>는 a<b 와 <i>다르다')])[0], '<p id="S2-b1">가상 <b>용어(term)</b>는 a&lt;b 와 &lt;i&gt;다르다</p>');
});
test('짝이 맞지 않는 굵은 글씨 표시는 뺌', () => {
  assert.equal(htmls([B(1, 'para', '앞이 잘린 용어</b> 설명')])[0], '<p id="S2-b1">앞이 잘린 용어 설명</p>');
});

const sec = [B(1, 'para', '도입 글'), B(2, 'h1', '2.1 가상 구조 Made-up Structure', { no: '2.1', en: 'Made-up Structure' }), B(3, 'h2', '중간 제목'), B(4, 'h3', '1) 작은 제목'), B(5, 'h4', '세부 제목'), B(6, 'h1', '2.2 가상 주기', { no: '2.2' }), B(7, 'h1', '참고 문헌')];
test('번호 붙은 절이 여럿인 원고: 절 제목을 살리고 장 제목은 번호로', () => {
  const p = build(sec), c = p.chapters[0];
  assert.deepEqual(c.blocks.map((b: { tag: string }) => b.tag), ['p', 'h2', 'h3', 'h3', 'h4', 'h2', 'h2']);
  assert.equal(c.blocks[1].html, '<h2 id="S2-b2">2.1 가상 구조 <span class="en" lang="en">Made-up Structure</span></h2>');
  assert.equal(c.title, '2장'); assert.equal((c.header.match(/2장/g) || []).length, 1);
  assert.deepEqual(p.untitled_chapters, ['2장']);
});
test('제목이 하나면 예전처럼 그 제목이 장, 번호 없는 둘째 h1은 절 제목', () => {
  const p = build([B(1, 'h1', '가상 장'), B(2, 'h2', '소제목'), B(3, 'h1', '맺음')]), c = p.chapters[0];
  assert.equal(c.title, '가상 장'); assert.deepEqual(p.untitled_chapters, []);
  assert.deepEqual(c.blocks.map((b: { tag: string }) => b.tag), ['h2', 'h2']);
});

test('상자는 종류·제목·항목을 갖춘 상자로', () => {
  const h = htmls([B(1, 'box', '더 알아보기∥가상 용어 Term ・갑: 첫 설명이다.  이어진 글이다.・을: 둘째 설명', {}), B(2, 'box', '핵심 요약 Key Note· 첫째 요점이다.· 둘째 요점이다.', {}), B(3, 'box', '상식 더하기∥가상 이상 Made-up Disease  본문이 이어진다.', {})]);
  assert.equal(h[0], '<aside class="box" role="note" id="S2-b1"><div class="bxt"><small>더 알아보기</small> 가상 용어 Term</div><ul><li>갑: 첫 설명이다.  이어진 글이다.</li><li>을: 둘째 설명</li></ul></aside>');
  assert.equal(h[1], '<aside class="box kn" role="note" id="S2-b2"><div class="bxt">핵심 요약 Key Note</div><ul><li>첫째 요점이다.</li><li>둘째 요점이다.</li></ul></aside>');
  assert.equal(h[2], '<aside class="box sg" role="note" id="S2-b3"><div class="bxt"><small>상식 더하기</small> 가상 이상 Made-up Disease</div><p>본문이 이어진다.</p></aside>');
});
test('활동 글과 번호 없는 참고문헌', () => {
  const h = htmls([B(1, 'activity', '① 칠하세요.'), B(2, 'ref', 'Writer A. Title.'), B(3, 'ref', 'Other B. Title.'), B(4, 'ref', '[1] 각주')]);
  assert.deepEqual(h, ['<div class="activity" id="S2-b1"><p>① 칠하세요.</p></div>', '<ol class="refs"><li>Writer A. Title.</li><li>Other B. Title.</li></ol>', '<p class="note">[1] 각주</p>']);
});
test("'2.1'처럼 적힌 그림 번호도 처음 인용한 문단 뒤에 놓음", () => {
  const p = build([B(1, 'para', '모양은 그림 2.1과 같다.'), B(2, 'para', '끝')], [{ no: '2.1', caption: '가상 그림', source_files: ['a.png'] }, { no: '3.1', caption: '다른 장', source_files: ['b.png'] }]);
  assert.deepEqual(p.chapters[0].blocks.map((b: { fig: string | null }) => b.fig), [null, '2.1', null]);
  assert.ok(p.chapters[0].blocks[1].html.includes('<b>그림 2.1</b> 가상 그림'));
});
