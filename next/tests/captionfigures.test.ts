import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PkgBuild } from '../lib/engine/pkgbuild.js';
import { parseCaption, captionsOf } from '../lib/pdffigures.ts';
import { classifyPdf, type PdfBlock } from '../lib/pdfstructure.ts';
import { toChapters } from '../lib/pdfchapters.ts';

const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const build = (blocks: { type: string; text: string }[], files: string[]) => PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko',
  chapters: toChapters([{ filename: '가상 ch.01.pdf', blocks: [{ type: 'h1', text: '1장 가상' }, ...blocks].map((b, i) => ({ seq: i, ...b })) }]),
  figures: [{ no: '1.1', caption: 'English caption', source_files: files }], videos: [], qrBase: '' } as never);

test('괄호 없는 그림 설명은 caption 블록에서만 읽음', () => {
  assert.deepEqual(parseCaption('그림 1.1 가상 구조. 설명', 'caption'), { no: '1.1', caption: '가상 구조. 설명' });
  assert.deepEqual(parseCaption('Fig. 3.2 Model.', 'caption'), { no: '3.2', caption: 'Model.' });
  assert.equal(parseCaption('그림 1.1 가상 구조', 'para'), null);
  assert.equal(parseCaption('표 1.1 가상 표', 'caption'), null);
  assert.deepEqual(parseCaption('[그림 1-1] 가상', 'caption'), { no: '1-1', caption: '가상' });
  assert.equal(captionsOf([{ seq: 1, page: 1, type: 'caption', text: '그림 1.1 가상', bbox: null, order: 0 }]).length, 1);
});

test('설명 줄 자리에 그림이 놓이고 원고의 설명을 씀', () => {
  const p = build([{ type: 'para', text: '본문이다(그림 1.1).' }, { type: 'caption', text: '그림 1.1 가상 구조.' }], ['a.jpg']);
  const f = p.chapters[0].blocks.filter((b: { fig: string | null }) => b.fig);
  assert.equal(f.length, 1); assert.equal(f[0].fig, '1.1');
  assert.ok(f[0].html.includes('<b>그림 1.1</b> 가상 구조.</figcaption>'), f[0].html);
  assert.deepEqual(p.unplaced_figures, []);
});

test('그림 파일이 없으면 설명 줄만 남김', () => {
  const p = build([{ type: 'caption', text: '그림 1.1 가상 구조.' }], []);
  assert.ok(p.chapters[0].blocks[0].html.includes('figcap-missing'));
});

test('세부 제목은 다음 글과 붙어 다님(있는 책만)', () => {
  assert.ok(build([{ type: 'h4', text: '세부' }, { type: 'para', text: '글' }], []).css.includes('.book h4{break-after:avoid}'));
  assert.ok(!build([{ type: 'h3', text: '작은' }], []).css.includes('.book h4{'));
});

test('원본과 대조해 정한 단계는 자동 지정이 바꾸지 않음', () => {
  const b = (seq: number, type: string, rule: string | null): PdfBlock => ({ seq, page: 2, type, text: '제목 ' + seq, infer_rule: rule, infer_confidence: rule ? '높음' : null, confirmed_at: null, meta: rule ? { orig: 'heading' } : null });
  assert.deepEqual(classifyPdf([b(1, 'h4', 'PDF: 원본 대조 · 세부 제목'), b(2, 'heading', null)]).map(p => [p.seq, p.type]), [[2, 'h2']]);
});

test('그림은 설명 줄 자리가 아니라 처음 말하는 문단 뒤로', () => {
  const order = (blocks: { type: string; text: string }[]) => {
    const p = PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters: toChapters([{ filename: '가상 ch.01.pdf', blocks: [{ type: 'h1', text: '1장 가상' }, ...blocks].map((b, i) => ({ seq: i, ...b })) }]),
      figures: ['1.1', '1.2', '1.10'].map(no => ({ no, caption: '', source_files: [no + '.jpg'] })), videos: [], qrBase: '' } as never);
    return p.chapters[0].blocks.map((b: { fig: string | null; html: string }) => b.fig || b.html.replace(/<[^>]+>/g, '')).join('|');
  };
  const para = (text: string) => ({ type: 'para', text }), cap = (no: string) => ({ type: 'caption', text: `그림 ${no} 설명` });
  assert.equal(order([para('가(그림 1.10).'), para('나(그림 1.1).'), para('다(그림 1.1).'), para('라.'), cap('1.1')]), '가(그림 1.10).|나(그림 1.1).|1.1|다(그림 1.1).|라.');   // 뒤에서 앞으로, 1.10과 구별
  assert.equal(order([cap('1.1'), para('가.'), para('나(그림 1.1).')]), '가.|나(그림 1.1).|1.1');                       // 앞에서 뒤로
  assert.equal(order([para('가(그림 1.1, 그림 1.2).'), para('나.'), cap('1.1'), cap('1.2')]), '가(그림 1.1, 그림 1.2).|1.1|1.2|나.');
  assert.equal(order([para('가.'), cap('1.1'), para('나.')]), '가.|1.1|나.');                                       // 본문에 없으면 그대로
});
