import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEpub, epubCss, uuidFromId, imageNames, mediaType, type EpubFiles } from '../lib/epub.ts';
import { epubFixture } from './epubFixture.ts';

const get = (fs: EpubFiles, p: string) => { const f = fs.find(x => x.path === p); assert.ok(f, `파일 없음: ${p}`); return String(f.data); };
const has = (fs: EpubFiles, p: string) => fs.some(x => x.path === p);
const build = async (over = {}) => { const { input, images } = epubFixture(over); return buildEpub(input, images); };

test('mimetype 맨 앞, container가 package.opf를 가리킴', async () => {
  const fs = await build();
  assert.deepEqual(fs[0], { path: 'mimetype', data: 'application/epub+zip' });
  assert.ok(get(fs, 'META-INF/container.xml').includes('full-path="OEBPS/package.opf"'));
});

test('opf 메타', async () => {
  const fs = await build();
  const opf = get(fs, 'OEBPS/package.opf');
  assert.ok(opf.includes('<dc:title>가짜 책</dc:title>'));
  assert.ok(opf.includes('<dc:creator>홍길동 지음</dc:creator>'));
  assert.ok(opf.includes('<dc:publisher>가짜출판</dc:publisher>'));
  assert.ok(opf.includes('<dc:language>ko</dc:language>'));
  assert.ok(opf.includes('<meta property="dcterms:modified">2026-12-21T09:30:00Z</meta>'));
  assert.ok(opf.includes('>urn:isbn:9788912345678</dc:identifier>'));
  assert.ok(!opf.includes('conformsTo'));
  for (const f of ['tableOfContents', 'readingOrder', 'alternativeText', 'structuralNavigation'])
    assert.ok(opf.includes(`<meta property="schema:accessibilityFeature">${f}</meta>`), f);
  assert.ok(opf.includes('<meta property="schema:accessibilityHazard">none</meta>'));
  assert.ok(opf.includes('<meta property="schema:accessModeSufficient">textual</meta>'));
  assert.ok(opf.includes('schema:accessibilitySummary'));
});

test('ISBN 없으면 책 id로 만든 고정 urn:uuid', async () => {
  const { input } = epubFixture();
  const book = { ...input.book, isbn: '' };
  const id = (o: string) => /<dc:identifier id="bookid">([^<]+)</.exec(o)?.[1];
  const a = id(get(await build({ book }), 'OEBPS/package.opf'));
  const b = id(get(await build({ book }), 'OEBPS/package.opf'));
  assert.match(a!, /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(a, b);
  assert.equal(a, 'urn:uuid:' + await uuidFromId(input.bookId));
  assert.notEqual(await uuidFromId('x'), await uuidFromId('y'));
});

test('XML 이스케이프: 제목·저자·출판사', async () => {
  const { input } = epubFixture();
  const fs = await build({ book: { ...input.book, title: 'A & B <C>', author_line: '"김" & 이', imprint: "O'Neil & Co" } });
  for (const p of ['OEBPS/package.opf', 'OEBPS/nav.xhtml', 'OEBPS/toc.ncx']) {
    const s = get(fs, p);
    assert.ok(s.includes('A &amp; B &lt;C&gt;'), p);
    assert.ok(!s.includes('A & B'), p);
  }
  const opf = get(fs, 'OEBPS/package.opf');
  assert.ok(opf.includes('&quot;김&quot; &amp; 이'));
  assert.ok(opf.includes('O&#39;Neil &amp; Co'));
  assert.ok(get(fs, 'OEBPS/cover.xhtml').includes('alt="A &amp; B &lt;C&gt;"'));
});

test('manifest·spine', async () => {
  const fs = await build();
  const opf = get(fs, 'OEBPS/package.opf');
  const hrefs = [...opf.matchAll(/<item [^>]*href="([^"]+)"/g)].map(m => m[1]);
  // EPUB 안 파일(mimetype·container·opf 빼고)이 모두 manifest에
  for (const f of fs) if (f.path.startsWith('OEBPS/') && f.path !== 'OEBPS/package.opf') assert.ok(hrefs.includes(f.path.slice(6)), f.path);
  for (const h of hrefs) assert.ok(has(fs, 'OEBPS/' + h), h);
  assert.ok(hrefs.includes('css/book.css') && hrefs.includes('nav.xhtml') && hrefs.includes('toc.ncx') && hrefs.includes('images/cover.jpg'));
  assert.match(opf, /<item [^>]*href="images\/cover\.jpg"[^>]*properties="cover-image"/);
  assert.match(opf, /<item [^>]*href="nav\.xhtml"[^>]*properties="nav"/);
  const idToHref = new Map([...opf.matchAll(/<item id="([^"]+)" href="([^"]+)"/g)].map(m => [m[1], m[2]]));
  const spine = [...opf.matchAll(/<itemref idref="([^"]+)"/g)].map(m => idToHref.get(m[1]));
  assert.deepEqual(spine, ['cover.xhtml', 'front.xhtml', 'text/front-fig.xhtml', 'text/c1.xhtml', 'text/c2.xhtml', 'text/c3.xhtml', 'text/c4.xhtml', 'text/c5.xhtml']);
  assert.ok(opf.includes('<spine toc="ncx">'));
});

test('XHTML 머리: xml 선언, epub 이름공간, 언어, css 링크', async () => {
  const fs = await build();
  for (const p of ['OEBPS/text/c1.xhtml', 'OEBPS/text/front-fig.xhtml', 'OEBPS/front.xhtml', 'OEBPS/cover.xhtml', 'OEBPS/nav.xhtml']) {
    const s = get(fs, p);
    assert.ok(s.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), p);
    assert.ok(s.includes('xmlns:epub="http://www.idpf.org/2007/ops"'), p);
    assert.ok(s.includes('lang="ko" xml:lang="ko"'), p);
  }
  assert.ok(get(fs, 'OEBPS/text/c2.xhtml').includes('<link rel="stylesheet" type="text/css" href="../css/book.css"/>'));
  assert.ok(get(fs, 'OEBPS/text/c1.xhtml').includes('<section epub:type="part"'));
  assert.ok(get(fs, 'OEBPS/text/c2.xhtml').includes('<section epub:type="chapter" role="doc-chapter"'));
});

test('front.xhtml: 있는 정보만', async () => {
  let f = get(await build(), 'OEBPS/front.xhtml');
  for (const s of ['가짜 책', '시험용 부제', '홍길동 지음', '가짜출판', '978-89-1234-567-8']) assert.ok(f.includes(s), s);
  f = get(await build({ book: { title: '가짜 책', lang: 'ko' as const } }), 'OEBPS/front.xhtml');
  assert.ok(f.includes('<h1') && !f.includes('ISBN') && !f.includes('홍길동'));
});

test('nav 2단, F0는 한눈에 보는 이 책', async () => {
  const fs = await build();
  const nav = get(fs, 'OEBPS/nav.xhtml');
  assert.ok(nav.includes('<nav epub:type="toc"'));
  assert.ok(nav.includes('<a href="text/front-fig.xhtml">한눈에 보는 이 책</a>'));
  assert.match(nav, /<li><a href="text\/c1\.xhtml">1부 원인<\/a><ol><li><a href="text\/c2\.xhtml">1장 첫 장<\/a><\/li><li><a href="text\/c3\.xhtml">2장 둘째 장<\/a><\/li><\/ol><\/li>/);
  assert.match(nav, /<li><a href="text\/c4\.xhtml">2부 회복<\/a><ol><li><a href="text\/c5\.xhtml">3장 응급<\/a><\/li><\/ol><\/li>/);
  assert.ok(nav.includes('epub:type="landmarks"'));
  const ff = get(fs, 'OEBPS/text/front-fig.xhtml');
  assert.ok(ff.includes('<h1 class="sr-only">한눈에 보는 이 책</h1>'));
  assert.ok(get(fs, 'OEBPS/css/book.css').includes('.sr-only{'));
  const ncx = get(fs, 'OEBPS/toc.ncx');
  assert.ok(ncx.includes('<text>한눈에 보는 이 책</text>'));
  assert.match(ncx, /<navPoint id="np-\d+" playOrder="\d+"><navLabel><text>1부 원인<\/text><\/navLabel><content src="text\/c1\.xhtml"\/><navPoint [^>]*><navLabel><text>1장 첫 장<\/text>/);
  assert.ok(ncx.includes('content="urn:isbn:9788912345678"'));
});

test('부 없는 책은 1단, F0 없는 책엔 front-fig 없음', async () => {
  const { input } = epubFixture();
  const fs = await build({ chapters: input.chapters.filter(c => c.kind !== 'part' && c.kind !== 'front') });
  const nav = get(fs, 'OEBPS/nav.xhtml');
  const toc = /<nav epub:type="toc"[\s\S]*?<\/nav>/.exec(nav)![0];
  assert.equal(toc.split('<ol>').length - 1, 1);
  assert.ok(!has(fs, 'OEBPS/text/front-fig.xhtml'));
  assert.ok(!get(fs, 'OEBPS/package.opf').includes('front-fig'));
  assert.ok(!nav.includes('한눈에 보는 이 책'));
  assert.deepEqual(fs.filter(f => f.path.startsWith('OEBPS/text/')).map(f => f.path), ['OEBPS/text/c1.xhtml', 'OEBPS/text/c2.xhtml', 'OEBPS/text/c3.xhtml']);
});

test('그림 src: ASCII 이름, 같은 파일은 manifest 한 번', async () => {
  const fs = await build();
  const c2 = get(fs, 'OEBPS/text/c2.xhtml'), c3 = get(fs, 'OEBPS/text/c3.xhtml');
  assert.ok(c2.includes('data-file="그림 1.png" src="../images/f002.png"'));
  assert.ok(c3.includes('data-file="그림 1.png" src="../images/f002.png"'));
  assert.ok(c3.includes('src="../images/f003.jpg"'));
  assert.ok(get(fs, 'OEBPS/text/front-fig.xhtml').includes('src="../images/f001.png"'));
  const opf = get(fs, 'OEBPS/package.opf');
  assert.equal(opf.split('href="images/f002.png"').length - 1, 1);
  assert.match(opf, /href="images\/f003\.jpg" media-type="image\/jpeg"/);
  assert.ok(has(fs, 'OEBPS/images/f001.png') && has(fs, 'OEBPS/images/f002.png') && has(fs, 'OEBPS/images/f003.jpg'));
  assert.ok(fs.find(f => f.path === 'OEBPS/images/f002.png')!.data instanceof Uint8Array);
});

test('받지 못한 그림 파일은 EPUB에 안 넣고 만들기는 계속', async () => {
  const { input, images } = epubFixture();
  images.delete('photo B.JPG');
  const fs = await buildEpub(input, images);
  assert.ok(!has(fs, 'OEBPS/images/f003.jpg'));
  assert.ok(!get(fs, 'OEBPS/package.opf').includes('f003.jpg'));
  assert.ok(get(fs, 'OEBPS/text/c3.xhtml').includes('src="../images/f003.jpg"'));   // 참조는 남음 → 자체 점검이 잡음
});

test('imageNames·mediaType', () => {
  const m = imageNames(['그림 1.png', 'B.JPG', 'c.jpeg', 'd.SVG', 'noext']);
  assert.deepEqual([...m.values()], ['f001.png', 'f002.jpg', 'f003.jpeg', 'f004.svg', 'f005']);
  assert.equal(imageNames(['a.png', 'a.png']).size, 1);
  assert.equal(mediaType('x.JPG'), 'image/jpeg');
  assert.equal(mediaType('x.jpeg'), 'image/jpeg');
  assert.equal(mediaType('x.png'), 'image/png');
  assert.equal(mediaType('x.gif'), 'image/gif');
  assert.equal(mediaType('x.svg'), 'image/svg+xml');
  assert.equal(mediaType('x.webp'), null);
  assert.equal(mediaType('x'), null);
});

test('중요 장 표시가 h1 앞에', async () => {
  const fs = await build();
  const c5 = get(fs, 'OEBPS/text/c5.xhtml');
  const mark = '<p class="key-mark">★ 꼭 먼저 읽을 장 · 3S 그리고 119</p>';
  assert.ok(c5.includes(mark));
  assert.ok(c5.indexOf(mark) < c5.indexOf('<h1'));
  assert.ok(!get(fs, 'OEBPS/text/c2.xhtml').includes('key-mark'));
  const esc = get(await build({ keyHits: [{ id: 'S5', band: 'A & <B>' }] }), 'OEBPS/text/c5.xhtml');
  assert.ok(esc.includes('★ 꼭 먼저 읽을 장 · A &amp; &lt;B&gt;'));
});

test('CSS 정리', () => {
  const out = epubCss('@import url(https://x);@page{size:a}.pagedjs_page{x:1}h1{break-before:page;color:red}@font-face{font-family:a}');
  for (const bad of ['@import', '@page', 'pagedjs', 'break-before', '@font-face', 'https://']) assert.ok(!out.includes(bad), bad);
  assert.ok(out.includes('color:red'));
});

test('CSS 정리: 중첩 @page, @media 안, page·string-set·running, 원격 url, 글꼴 일반 이름', () => {
  const out = epubCss(
    '/* 주석 */@page :left{@top-center{content:string(t)}margin:1mm}' +
    '@media screen{.pagedjs_x .a{color:blue}.b{page:kc-1;color:green}}' +
    '.c,.pagedjs_page .d{break-after:avoid;break-inside:avoid;string-set:t content();color:navy}' +
    '.run{position:running(head)}.e{position:relative}' +
    '.bg{background:url("https://x/y.png");mask:url(data:image/svg+xml;utf8,<svg/>) center;color:teal}' +
    'article.chapter:has(> header#S5){page:kc-S5}' +
    ':root{--body-font:"Noto Serif KR","Nanum Myeongjo",serif}body{font-family:"Noto Sans KR",sans-serif}.dlg{font-family:var(--x,"A",sans-serif)}');
  for (const bad of ['@page', 'pagedjs', 'break-', 'page:', 'string-set', 'running', 'https://', '주석', 'Noto', 'kc-S5']) assert.ok(!out.includes(bad), bad);
  for (const ok of ['@media screen{', '.b{color:green}', '.c{color:navy}', '.e{position:relative}', 'mask:url(data:image/svg+xml;utf8,<svg/>) center', 'color:teal', '--body-font:serif', 'font-family:sans-serif', 'font-family:var(--x,"A",sans-serif)']) assert.ok(out.includes(ok), ok);
  assert.ok(!out.includes('.run{'));
});

test('장 사이 링크: 대상 파일로, 없으면 링크 풀기', async () => {
  const c2 = get(await build(), 'OEBPS/text/c2.xhtml');
  assert.ok(c2.includes('<a href="c3.xhtml#fig-S2-F1">그림 2-1</a>'));
  assert.ok(c2.includes('<a href="c3.xhtml#fig-S2-F1">그림 2-1</a>을 보세요. 없는 곳도 있습니다.'));
  assert.ok(!c2.includes('#nowhere'));
});

test('header·blocks는 toXhtml을 거침', async () => {
  const { input } = epubFixture();
  const chapters = input.chapters.map(c => c.id === 'S5' ? { ...c, blocks: [{ html: '<p>가짜&nbsp;문장<br>둘째 줄</p>' }] } : c);
  const toXhtml = (h: string) => h.replace(/&nbsp;/g, '&#160;').replace(/<br>/g, '<br/>').replace(/<h1>/g, '<h1 data-x="1">');
  const fs = await build({ chapters, toXhtml });
  const c5 = get(fs, 'OEBPS/text/c5.xhtml');
  assert.ok(c5.includes('<p>가짜&#160;문장<br/>둘째 줄</p>'));
  assert.ok(c5.includes('<h1 data-x="1">응급</h1>'));
});

test('표지 없으면 cover 파일 없음', async () => {
  const fs = await build({ cover: null });
  assert.ok(!has(fs, 'OEBPS/cover.xhtml') && !has(fs, 'OEBPS/images/cover.jpg'));
  assert.ok(!get(fs, 'OEBPS/package.opf').includes('cover'));
});

test('영어 책은 lang en', async () => {
  const { input } = epubFixture();
  const fs = await build({ book: { ...input.book, lang: 'en' as const } });
  assert.ok(get(fs, 'OEBPS/package.opf').includes('<dc:language>en</dc:language>'));
  assert.ok(get(fs, 'OEBPS/text/c1.xhtml').includes('lang="en" xml:lang="en"'));
});

test('차례 nav 안은 제목 하나와 <ol> 하나뿐(p 없음)', async () => {
  const nav = get(await build(), 'OEBPS/nav.xhtml');
  const toc = /<nav epub:type="toc"[\s\S]*?<\/nav>/.exec(nav)![0];
  assert.match(toc, /<h1>차례<\/h1><ol>/);
  assert.ok(!toc.includes('<p'));
});

test('장이 없어도 빈 <ol> 없음: 책 제목으로 front.xhtml 한 항목', async () => {
  const fs = await build({ chapters: [] });
  const nav = get(fs, 'OEBPS/nav.xhtml'), ncx = get(fs, 'OEBPS/toc.ncx');
  assert.ok(!nav.includes('<ol></ol>'));
  assert.ok(nav.includes('<ol><li><a href="front.xhtml">가짜 책</a></li></ol>'));
  assert.ok(ncx.includes('<text>가짜 책</text></navLabel><content src="front.xhtml"/>'));
  assert.ok(!ncx.includes('<navMap></navMap>'));
});

test('ISBN-10 확인 글자 X는 남김', async () => {
  const { input } = epubFixture();
  const opf = get(await build({ book: { ...input.book, isbn: '89-7044-123-x' } }), 'OEBPS/package.opf');
  assert.ok(opf.includes('>urn:isbn:897044123X</dc:identifier>'));
});
