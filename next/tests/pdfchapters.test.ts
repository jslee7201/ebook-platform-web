import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsSplit, toChapters } from '../lib/pdfchapters.ts';
import { PkgBuild } from '../lib/engine/pkgbuild.js';

const B = (seq: number, type: string, text: string | null = null) => ({ seq, type, text: text ?? type });
const pdfBlocks = () => [
  B(1, 'para', '앞글'), B(2, 'part', '1부 원인'), B(3, 'h1', '1장. 두 가지'), B(4, 'h2', '소제목'),
  B(5, 'break'), B(6, 'para', '본문'), B(7, 'skip', '쪽번호'), B(8, 'label', 'LABELTEXT'), B(12, 'label', '*'), B(13, 'label', '† '),
  B(9, 'heading', '남은 제목'), B(10, 'h1', '프롤로그'), B(11, 'para', '끝'),
];
const tpl = { imprint: '', layout: {}, sizes: {}, page_css: '', css: '', font_link: '' };
const build = (chapters: unknown[]) =>
  PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters, figures: [], videos: [], qrBase: '' } as never);

test('docx 두 원고는 나누지 않고 원고 하나 = 장 하나', () => {
  const ms = [
    { filename: 'Section1 (A).docx', blocks: [B(1, 'h1', 'x')] },
    { filename: 'Section2 (B).docx', blocks: [B(1, 'h1', 'y')] },
  ];
  assert.equal(needsSplit(ms), false);
  assert.deepEqual(toChapters(ms), [
    { id: 'S1', no: 1, author: 'A', label: 'Section1 (A).docx', blocks: ms[0].blocks },
    { id: 'S2', no: 2, author: 'B', label: 'Section2 (B).docx', blocks: ms[1].blocks },
  ]);
});

test('part·h1 없는 PDF는 나누지 않는다', () => {
  assert.equal(needsSplit([{ filename: 'a.PDF', blocks: [B(1, 'para'), B(2, 'h2')] }]), false);
});

test('PDF 한 원고를 부·장으로 나눈다', () => {
  const ms = [{ filename: 'book.pdf', blocks: pdfBlocks() }];
  assert.equal(needsSplit(ms), true);
  const ch = toChapters(ms);
  assert.equal(ch.length, 3);
  assert.deepEqual([ch[0].id, ch[0].kind, ch[0].chapLabel, ch[0].title, ch[0].blocks], ['P1', 'part', '1부', '원인', []]);
  assert.deepEqual([ch[1].id, ch[1].no, ch[1].chapLabel, ch[1].title], ['S1', 1, '1장', '두 가지']);
  assert.deepEqual(ch[1].blocks.map(b => b.type), ['para', 'h1', 'h2', 'break', 'para', 'label', 'h2']);
  assert.deepEqual([ch[2].id, ch[2].no, ch[2].chapLabel, ch[2].title], ['S2', 2, null, '프롤로그']);
  assert.deepEqual(ch[2].blocks.map(b => b.type), ['h1', 'para']);
});

test('첫 장 앞 본문은 사라지지 않고, 한글 원고는 번호를 이어 받는다', () => {
  const ms = [
    { filename: 'book.pdf', blocks: [B(1, 'para', '앞'), B(2, 'h1', '1장 가')] },
    { filename: '3 (C).hwp', blocks: [B(1, 'h1', 'z')] },
  ];
  const ch = toChapters(ms);
  assert.deepEqual(ch[0].blocks.map(b => b.text), ['앞', '1장 가']);
  assert.deepEqual([ch[1].id, ch[1].no, ch[1].author], ['S2', 2, 'C']);
});

test('PkgBuild: 부 쪽·번호 없는 장·장면 구분·각주(label)는 작은 글씨, 기호만 있는 줄은 뺌', () => {
  const pk = build(toChapters([{ filename: 'book.pdf', blocks: pdfBlocks() }]));
  const [p1, s1, s2] = pk.chapters;
  assert.match(p1.header, /part-open/);
  assert.match(p1.header, /1부/);
  assert.match(p1.header, /<h1>원인<\/h1>/);
  assert.equal(p1.blocks.length, 0);
  assert.match(s1.header, /1장/);
  assert.doesNotMatch(s2.header, /chap-no/);
  assert.match(s2.header, /프롤로그/);
  const all = pk.chapters.flatMap((c: { blocks: { html: string }[] }) => c.blocks.map(b => b.html)).join('');
  assert.match(all, /class="scene-break"/);
  assert.match(all, /<p class="fn" id="[^"]+">LABELTEXT<\/p>/);
  assert.doesNotMatch(all, />\*<|>†/);
  assert.match(pk.css, /\.fn\{/);
  assert.match(pk.css, /\.scene-break/);
});

test('PkgBuild: 필드 없는 장은 지금 동작 그대로', () => {
  const pk = build([{ id: 'S1', no: 1, author: '', label: 'x', blocks: [B(1, 'h1', '제목'), B(2, 'label', 'L')] }]);
  assert.match(pk.chapters[0].header, /절 1/);
  assert.match(pk.chapters[0].blocks[0].html, />L</);
  assert.doesNotMatch(pk.css, /scene-break/);
});

test('PkgBuild: 번호 있는 장만 data-label 표식, 옛 장은 표식 없음', () => {
  const pk = build(toChapters([{ filename: 'book.pdf', blocks: pdfBlocks() }]));
  assert.match(pk.chapters[1].header, /data-label="1장"/);
  assert.doesNotMatch(pk.chapters[2].header, /data-label/);
  assert.doesNotMatch(pk.chapters[0].header, /data-label/);
  assert.equal(pk.chapters[1].chap_label, '1장');
  const old = build([{ id: 'S1', no: 1, author: '', label: 'x', blocks: [B(1, 'h1', '제목')] }]);
  assert.doesNotMatch(old.chapters[0].header, /data-label/);
  assert.equal('chap_label' in old.chapters[0], false);
});

test('PkgBuild: 부 라벨이 없으면 chap-no 없음, 제목 없는 장은 h1 없음', () => {
  const pk = build([
    { id: 'P1', no: 0, author: '', label: 'x', kind: 'part', chapLabel: null, title: '프롤로그부', blocks: [] },
    { id: 'S1', no: 1, author: '', label: 'x', blocks: [B(1, 'para', '앞')], chapLabel: null, title: '' },
  ]);
  assert.doesNotMatch(pk.chapters[0].header, /chap-no/);
  assert.match(pk.chapters[0].header, /part-open/);
  assert.doesNotMatch(pk.chapters[1].header, /<h1>/);
  assert.equal(pk.chapters[1].blocks.length, 1);
});

test('빈 제목: 1장.만 있으면 라벨이 제목', () => {
  const ch = toChapters([{ filename: 'a.pdf', blocks: [B(1, 'h1', '1장.'), B(2, 'para')] }]);
  assert.deepEqual([ch[0].chapLabel, ch[0].title], ['1장', '1장']);
});

test('PDF 뒤 DOCX: 번호가 이어지고 docx 라벨은 파일 이름', () => {
  const ch = toChapters([
    { filename: 'book.pdf', blocks: [B(1, 'h1', '1장 가'), B(2, 'h1', '2장 나')] },
    { filename: 'Section9 (K).docx', blocks: [B(1, 'h1', 'x')] },
  ]);
  assert.deepEqual(ch.map(c => c.id), ['S1', 'S2', 'S3']);
  assert.equal(ch[2].label, 'Section9 (K).docx');
  assert.equal(ch[2].author, 'K');
  assert.equal(ch[2].chapLabel, undefined);
});

test('부만 있는 PDF: 부 번호표가 이어지고 남은 글은 제목 없는 장으로 보존', () => {
  const ch = toChapters([{ filename: 'p.pdf', blocks: [B(1, 'part', '1부 가'), B(2, 'para', '글'), B(3, 'part', '2부 나'), B(4, 'para', '글2')] }]);
  assert.deepEqual(ch.map(c => c.id), ['P1', 'P2', 'S1']);
  assert.equal(ch[2].title, '');
  assert.equal(ch[2].chapLabel, null);
  assert.deepEqual(ch[2].blocks.map(b => b.text), ['글', '글2']);
});

// --- [그림 N-M] 설명 줄 자리 그림 ---
import { parseCaption, normNo } from '../lib/pdffigures.ts';
const buildF = (chapters: unknown[], figures: unknown[], lang = 'ko') =>
  PkgBuild.build({ template: tpl, book: { title: 'T' }, lang, chapters, figures, videos: [], qrBase: '' } as never);
const splitCh = (blocks: unknown[]) => [{ id: 'S1', no: 1, kind: null, chapLabel: '1장', title: '가', blocks }];

test('장 나눈 PDF 장: 설명 줄 자리에 그림, 설명 문단은 내지 않음', () => {
  const pk = buildF(splitCh([B(1, 'para', '앞'), B(2, 'para', '[그림 1-1] 설명')]),
    [{ no: '1-1', caption: '설명', source_files: ['PDF-1-1-1.jpg'] }]);
  const html = pk.chapters[0].blocks.map((b: { html: string }) => b.html).join('');
  assert.match(html, /<figure id="fig-1-1"/);
  assert.match(html, /그림 1-1/);
  assert.match(html, /data-file="PDF-1-1-1.jpg"/);
  assert.doesNotMatch(html, /<p id="S1-b2">/);
  assert.deepEqual(pk.figure_files, ['PDF-1-1-1.jpg']);
  assert.deepEqual(pk.unplaced_figures, []);
});

test('장 나눈 장: 줄표 번호·영어 라벨·그림 없음은 figcap-missing, 놓이지 않은 그림은 unplaced_figures', () => {
  const pk = buildF(splitCh([B(1, 'para', '[그림 1–2] 선 도표')]),
    [{ no: '9-9', caption: 'x', source_files: ['a.jpg'] }]);
  assert.match(pk.chapters[0].blocks[0].html, /<p class="figcap-missing" id="fig-1-2">\[그림 1–2\] 선 도표<\/p>/);
  assert.deepEqual(pk.unplaced_figures, ['9-9']);
  const en = buildF(splitCh([B(1, 'label', '[그림 연구 이야기 2-1] y')]),
    [{ no: '연구 이야기 2-1', caption: 'y', source_files: ['b.jpg'] }], 'en');
  assert.match(en.chapters[0].blocks[0].html, /<figure id="fig-연구 이야기 2-1"/);
  assert.match(en.chapters[0].blocks[0].html, /<b>Figure 연구 이야기 2-1<\/b>/);
});

test('장 나눈 장: 놓인 그림 id는 fig-원래번호(엔진 id.slice(4)와 맞음), 설명 없는 문단은 sanitized id', () => {
  const pk = buildF(splitCh([B(1, 'para', '[그림 연구 이야기 2-1] y'), B(2, 'para', '[그림 연구 이야기 3-1] z')]),
    [{ no: '연구 이야기 2-1', caption: 'y', source_files: ['b.jpg'] }]);
  const bl = pk.chapters[0].blocks.map((b: { html: string }) => b.html);
  const m = bl[0].match(/<figure id="([^"]+)"/);
  assert.equal(m[1], 'fig-연구 이야기 2-1');
  assert.equal(m[1].slice(4), '연구 이야기 2-1');
  assert.match(bl[1], /<p class="figcap-missing" id="fig-연구_이야기_3-1">/);
});

test('옛 장(나누지 않음): S1-F1 그림은 지금처럼 인용 자리에, unplaced 비어 있음', () => {
  const pk = buildF([{ id: 'S1', no: 1, blocks: [B(1, 'h1', 't'), B(2, 'para', '그림 1.1 참고'), B(3, 'para', '[그림 1-1] 그대로')] }],
    [{ no: 'S1-F1.1', caption: 'c', source_files: ['f.jpg'] }]);
  const bl = pk.chapters[0].blocks.map((b: { html: string }) => b.html);
  assert.match(bl[1], /<figure id="fig-S1-F1.1"/);
  assert.match(bl[1], /<b>그림 1.1<\/b>/);
  assert.match(bl[2], /<p id="S1-b3">\[그림 1-1\] 그대로<\/p>/);
  assert.deepEqual(pk.unplaced_figures, []);
});

test('엔진과 lib의 설명 줄 해석이 같다', () => {
  for (const t of ['[그림 1–2] x', '[그림 연구 이야기 2-1] y', '[그림  3 — 4 ] z', '그림 1-1', '[그림 ] q']) {
    const lib = parseCaption(t);
    const pk = buildF(splitCh([B(1, 'para', t)]), [{ no: lib ? lib.no : 'none', caption: 'CAP', source_files: ['q.jpg'] }]);
    const html = pk.chapters[0].blocks.map((b: { html: string }) => b.html).join('');
    if (lib) { assert.match(html, /<figure /); assert.equal(pk.unplaced_figures.length, 0); assert.ok(normNo(lib.no) === lib.no); }
    else assert.doesNotMatch(html, /<figure /);
  }
});

test('장 나눈 장: S1-F1.1 그림은 인용 배치·장 끝 몰아넣기 없이 unplaced', () => {
  const pk = buildF(splitCh([B(1, 'para', '그림 1.1 참고')]), [{ no: 'S1-F1.1', caption: 'c', source_files: ['f.jpg'] }]);
  assert.doesNotMatch(pk.chapters[0].blocks.map((b: { html: string }) => b.html).join(''), /<figure/);
  assert.deepEqual(pk.unplaced_figures, ['S1-F1.1']);
});

test('장 나눈 장: 파일 없는 그림은 figcap-missing이고 unplaced 아님, 중복 설명은 처음만 그림', () => {
  const nofile = buildF(splitCh([B(1, 'para', '[그림 2-1] a')]), [{ no: '2-1', caption: 'a', source_files: [] }]);
  assert.match(nofile.chapters[0].blocks[0].html, /figcap-missing/);
  assert.deepEqual(nofile.unplaced_figures, []);
  const dup = buildF(splitCh([B(1, 'para', '[그림 3-1] a'), B(2, 'para', '[그림 3-1] a')]), [{ no: '3-1', caption: 'a', source_files: ['d.jpg'] }]);
  assert.match(dup.chapters[0].blocks[0].html, /<figure/);
  assert.match(dup.chapters[0].blocks[1].html, /figcap-missing/);
  assert.deepEqual(dup.unplaced_figures, []);
});

test('장 나눈 장: h2 설명 줄은 배치, skip 줄은 무시, 파일 둘이면 figgrid', () => {
  const pk = buildF(splitCh([B(1, 'h2', '[그림 4-1] a'), B(2, 'skip', '[그림 4-2] b')]),
    [{ no: '4-1', caption: 'a', source_files: ['x.jpg', 'y.jpg'] }, { no: '4-2', caption: 'b', source_files: ['z.jpg'] }]);
  const html = pk.chapters[0].blocks.map((b: { html: string }) => b.html).join('');
  assert.match(html, /<div class="figgrid">/);
  assert.doesNotMatch(html, /z\.jpg/);
  assert.deepEqual(pk.unplaced_figures, ['4-2']);
});

test('대화 블록: <p class="dialog">로 나오고 본문은 class 없음, 인용 그림은 그 문단 바로 뒤', () => {
  const pk = buildF([{ id: 'S1', no: 1, blocks: [B(1, 'h1', '제목'), B(2, 'dialog', '“과거력은? 그림 1.1 보세요.”'), B(3, 'para', '본문')] }],
    [{ no: 'S1-F1.1', caption: 'c', source_files: ['f.jpg'] }]);
  const bl = pk.chapters[0].blocks.map((b: { html: string }) => b.html);
  const html = bl.join('');
  assert.equal((html.match(/<p class="dialog" id="/g) || []).length, 1);
  assert.match(html, /<p id="S1-b3">본문<\/p>/);
  const i = bl.findIndex((h: string) => h.startsWith('<p class="dialog" id="'));
  assert.match(bl[i + 1], /<figure id="fig-S1-F1.1"/);
  assert.match(bl[i + 2], /<p id="S1-b3">/);
});

test('대화 블록: 대화용 CSS 두 줄이 패키지 css에 있고, 대화 없으면 블록 HTML은 para와 같음', () => {
  const pk = buildF([{ id: 'S1', no: 1, blocks: [B(1, 'h1', '제목'), B(2, 'dialog', '“네”')] }], [], 'en');
  assert.ok(pk.css.includes('.book p.dialog{font-family:var(--dialog-font,"Noto Sans KR","Malgun Gothic","Apple SD Gothic Neo",sans-serif)}'));
  assert.ok(pk.css.includes('html[lang=en] .book p.dialog{font-family:"Noto Sans","Noto Sans KR",sans-serif}'));
  const ko = buildF([{ id: 'S1', no: 1, blocks: [B(1, 'h1', '제목'), B(2, 'dialog', '“네”')] }], []);
  assert.ok(ko.css.includes('.book p.dialog{'));
  const a = buildF([{ id: 'S1', no: 1, blocks: [B(1, 'h1', '제목'), B(2, 'para', '“네”')] }], []);
  assert.match(a.chapters[0].blocks[0].html, /^<p id="S1-b2">/);
});

const fr = (no: string, files: string[]) => ({ no, caption: '', source_files: files });
const frontCh = () => [
  { id: 'S1', no: 1, kind: null, chapLabel: null, title: '프롤로그', blocks: [B(1, 'para', '글')] },
  { id: 'P1', no: 2, kind: 'part', chapLabel: '1부', title: '원인', blocks: [] },
  { id: 'S2', no: 3, kind: null, chapLabel: '1장', title: '가', blocks: [B(1, 'para', '글')] },
];

test('앞부분 그림: 첫 부 앞에 번호 순서로', () => {
  const p = buildF(frontCh(), [fr('앞-2', ['b.png']), fr('앞-1', ['a.png'])]);
  assert.deepEqual(p.chapters.map((c: { id: string }) => c.id), ['S1', 'F0', 'P1', 'S2']);
  const f0 = p.chapters[1];
  assert.equal(f0.blocks.length, 2);
  assert.match(f0.blocks[0].html, /data-file="a\.png"/);
  assert.match(f0.blocks[1].html, /data-file="b\.png"/);
  assert.match(f0.blocks[0].html, /id="front-1"/);
  assert.ok(f0.blocks.every((b: { fig: unknown }) => b.fig === null));
  assert.ok(p.figure_files.includes('a.png') && p.figure_files.includes('b.png'));
  assert.ok(!p.unplaced_figures.includes('앞-1') && !p.unplaced_figures.includes('앞-2'));
  assert.ok(p.css.includes('figure.fullpage'));
  assert.ok(p.css.includes('.book:not(.memo) figure.fullpage img{'));
  // 인쇄 출력에서는 --pagedjs-height에 재단 여백이 들어가 그림이 넘침 → 재단 여백 없는 쪽 상자 높이로
  assert.ok(p.css.includes('max-height:calc(var(--pagedjs-pagebox-height, 225mm) - var(--pagedjs-margin-top, 20mm) - var(--pagedjs-margin-bottom, 20mm) - 10mm)'));
  assert.ok(!p.css.includes('var(--pagedjs-height'));
  // 왼쪽 쪽 시작은 그림이 아니라 앞부분 장 자체에(그림에 두면 장 나눔 뒤에 한 번 더 나뉨)
  assert.ok(p.css.includes('.book article.chapter:has(> .front-open){break-before:left}'));
  assert.ok(p.css.includes('.book figure#front-1{break-before:auto}'));
  assert.ok(!p.css.includes('height:100%'));
  assert.ok(!/\([^)]*,[^)]*\)\s*\{/.test(p.css.split('figure.fullpage')[1] || ''));
});

test('앞부분 그림: 부 없으면 맨 앞', () => {
  const p = buildF(splitCh([B(1, 'para', '글')]), [fr('앞-1', ['a.png'])]);
  assert.equal(p.chapters[0].id, 'F0');
});

test('앞부분 그림: 파일 없는 것은 뺌', () => {
  const p = buildF(frontCh(), [fr('앞-1', []), fr('앞-2', ['b.png'])]);
  const f0 = p.chapters.find((c: { id: string }) => c.id === 'F0');
  assert.equal(f0.blocks.length, 1);
  assert.match(f0.blocks[0].html, /b\.png/);
  const none = buildF(frontCh(), [fr('앞-1', [])]);
  assert.ok(!none.chapters.some((c: { id: string }) => c.id === 'F0'));
  // 뺀 것은 알림용 목록에(조용히 사라지지 않게)
  assert.deepEqual(p.empty_front_figures, ['앞-1']);
  assert.deepEqual(none.empty_front_figures, ['앞-1']);
});

test('앞부분 그림이 모두 파일이 있으면 빈 목록', () => {
  const p = buildF(frontCh(), [fr('앞-1', ['a.png'])]);
  assert.deepEqual(p.empty_front_figures, []);
});

test('앞부분 그림이 없으면 패키지 그대로', () => {
  const p = buildF(frontCh(), []);
  assert.ok(!p.chapters.some((c: { id: string }) => c.id === 'F0'));
  assert.ok(!p.css.includes('figure.fullpage'));
});

test('장 나눈 책: 미리보기 표지의 장 목록 줄(내부 순번이라 0장 등이 보임)을 숨김', () => {
  const pk = buildF(splitCh([B(1, 'para', '글')]), []);
  assert.ok(pk.css.includes('.book>.cover p:first-of-type{display:none}'));
  // 원고 하나 = 장 하나인 책(장 나누기 안 거침)은 그대로
  const plain = PkgBuild.build({ template: tpl, book: { title: 'T' }, lang: 'ko', chapters: [{ id: 'S1', no: 1, blocks: [B(1, 'h1', '제목'), B(2, 'para', '글')] }], figures: [], videos: [], qrBase: '' } as never);
  assert.ok(!plain.css.includes('.book>.cover p:first-of-type{display:none}'));
});
