import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEpub, epubCss, uuidFromId, imageNames, mediaType, unesc, type EpubFiles } from '../lib/epub.ts';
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
  assert.ok(opf.includes('<dc:creator id="p1">홍길동</dc:creator>'));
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
  assert.deepEqual(spine, ['cover.xhtml', 'nav.xhtml', 'front.xhtml', 'text/front-fig.xhtml', 'text/c1.xhtml', 'text/c2.xhtml', 'text/c3.xhtml', 'text/c4.xhtml', 'text/c5.xhtml']);
  assert.ok(opf.includes('<spine toc="ncx">'));
  assert.ok(opf.includes('<itemref idref="nav" linear="no"/>'));   // 바로 가기의 차례 링크가 spine 안 파일을 가리키게
  const noCover = get(await build({ cover: null }), 'OEBPS/package.opf');
  assert.match(noCover, /<spine toc="ncx">\s*<itemref idref="nav" linear="no"\/>\s*<itemref idref="front"\/>/);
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
  const c3 = get(fs, 'OEBPS/text/c3.xhtml');
  assert.ok(!c3.includes('f003.jpg'));                                  // 없는 파일 참조는 남기지 않음
  assert.ok(!c3.includes('data-file="photo B.JPG"'));
  assert.ok(c3.includes('<span class="img-missing">그림 2-1 사진</span>'));  // 대체 글은 남김
  assert.ok(c3.includes('<figure id="fig-S2-F1"') && c3.includes('<figcaption><b>그림 2-1</b>'));   // 그림 틀·설명은 그대로
  assert.ok(c3.includes('src="../images/f002.png"'));                   // 받은 그림은 그대로
});

test('받지 못한 그림인데 alt가 비면 span도 없음', async () => {
  const { input, images } = epubFixture();
  const chapters = input.chapters.map(c => c.id === 'S5' ? { ...c, blocks: [{ html: '<figure id="fig-x"><img data-file="없음.png" src="" alt=""/></figure>' }] } : c);
  const fs = await buildEpub({ ...input, chapters }, images);
  const c5 = get(fs, 'OEBPS/text/c5.xhtml');
  assert.ok(c5.includes('<figure id="fig-x"></figure>'));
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

test('테마 CSS가 먹도록: html data-theme, body class book, article.chapter 안에 header가 바로', async () => {
  const css = '.book p.dialog{color:red}html[data-theme=health] .book h1{color:blue}';
  const fs = await build({ css, theme: 'health' });
  const c2 = get(fs, 'OEBPS/text/c2.xhtml');
  assert.match(c2, /<html [^>]*data-theme="health"/);
  assert.ok(c2.includes('<body class="book"'));
  assert.match(c2, /<article class="chapter">\s*<header /);   // article.chapter:has(> header#S5) 같은 선택자가 맞게
  assert.ok(c2.includes('<section epub:type="chapter" role="doc-chapter">\n<article class="chapter">'));
  for (const p of ['OEBPS/cover.xhtml', 'OEBPS/front.xhtml', 'OEBPS/nav.xhtml', 'OEBPS/text/front-fig.xhtml', 'OEBPS/text/c1.xhtml']) {
    const s = get(fs, p);
    assert.match(s, /<html [^>]*data-theme="health"/, p);
    assert.ok(s.includes('<body class="book"'), p);
  }
  assert.ok(get(fs, 'OEBPS/text/front-fig.xhtml').includes('<article class="chapter">'));
  const out = get(fs, 'OEBPS/css/book.css');
  assert.ok(out.includes('.book p.dialog{color:red}') && out.includes('html[data-theme=health] .book h1{color:blue}'));
  assert.match(get(await build({ theme: 'a"b' }), 'OEBPS/text/c2.xhtml'), /data-theme="a&quot;b"/);
});

test('원격 자원: http(s) 그림은 대체 글만 남기고, 동영상·iframe 등은 빼고, 바깥 링크는 둠', async () => {
  const { input } = epubFixture();
  const blocks = [
    { html: '<aside class="box video" role="note" id="vid-1"><img src="https://x.example/qr/1.png" alt="QR code for 영상 1"/><div><div class="vt">영상 1</div></div></aside>' },
    { html: '<p><img src="http://x.example/a.png" alt=""/>그림 없음 <a href="https://x.example/page">바깥 링크</a></p>' },
    { html: '<iframe src="https://www.youtube.com/embed/abc"></iframe>' },
    { html: '<video controls="controls"><source src="https://x.example/v.mp4" type="video/mp4"/>대체</video>' },
    { html: '<audio src="https://x.example/a.mp3"></audio><embed src="https://x.example/e.swf"/><object data="https://x.example/o"></object><script src="https://x.example/s.js"></script>' },
    { html: '<p>뒤 문장</p>' },
  ];
  const chapters = input.chapters.map(c => c.id === 'S5' ? { ...c, blocks } : c);
  const c5 = get(await build({ chapters }), 'OEBPS/text/c5.xhtml');
  assert.doesNotMatch(c5, /(src|data)="(https?:)?\/\//);
  for (const t of ['<iframe', '<video', '<audio', '<source', '<embed', '<object', '<script']) assert.ok(!c5.includes(t), t);
  assert.ok(c5.includes('<span class="img-remote">QR code for 영상 1</span>'));
  assert.ok(c5.includes('<div class="vt">영상 1</div>'));
  assert.ok(c5.includes('<p>그림 없음 <a href="https://x.example/page">바깥 링크</a></p>'));
  assert.ok(c5.includes('<p>뒤 문장</p>'));
});

test('id: 한 파일 안 중복은 -2·-3으로, XML 이름에 안 맞는 글자는 -로, 링크도 따라감', async () => {
  const { input } = epubFixture();
  const s1 = input.chapters.find(c => c.id === 'S1')!;
  const s2 = input.chapters.find(c => c.id === 'S2')!;
  const chapters = input.chapters.map(c => c === s1 ? { ...c, blocks: [...c.blocks, { html: '<p><a href="#fig 9">그림 9</a> <a href="#9장">9장</a></p>' }] }
    : c === s2 ? { ...c, blocks: [...c.blocks,
      { html: '<p class="figcap-missing" id="fig-S2-F1">설명만</p>' },
      { html: '<p id="fig-S2-F1">셋째</p>' },
      { html: '<figure id="fig 9"><figcaption>공백 id</figcaption></figure><h2 id="9장">숫자로 시작</h2>' }] } : c);
  const fs = await build({ chapters });
  const c3 = get(fs, 'OEBPS/text/c3.xhtml');
  assert.ok(c3.includes('<figure id="fig-S2-F1"'));
  assert.ok(c3.includes('<p class="figcap-missing" id="fig-S2-F1-2">'));
  assert.ok(c3.includes('<p id="fig-S2-F1-3">'));
  assert.ok(c3.includes('<figure id="fig-9">'));
  assert.ok(c3.includes('<h2 id="id-9장">'));
  const c2 = get(fs, 'OEBPS/text/c2.xhtml');
  assert.ok(c2.includes('<a href="c3.xhtml#fig-S2-F1">그림 2-1</a>'));   // 중복이면 첫 번째로
  assert.ok(c2.includes('<a href="c3.xhtml#fig-9">그림 9</a>'));
  assert.ok(c2.includes('<a href="c3.xhtml#id-9장">9장</a>'));
});

test('그림 이름: 패키지 figure_files의 HTML 이스케이프를 풀어 블록 이름과 맞춤', async () => {
  assert.equal(unesc('A &amp; B &lt;C&gt; &quot;d&quot; &#39;e&#39;'), 'A & B <C> "d" \'e\'');
  const { input, images } = epubFixture();
  const chapters = input.chapters.map(c => c.id === 'S5' ? { ...c, blocks: [{ html: '<figure id="fig-a"><img data-file="A &amp; B.png" src="" alt="그림"/></figure>' }] } : c);
  images.set('A & B.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9]));
  const fs = await buildEpub({ ...input, chapters, figureFiles: [...input.figureFiles, 'A &amp; B.png'] }, images);
  const opf = get(fs, 'OEBPS/package.opf');
  assert.equal([...opf.matchAll(/href="images\/f\d+/g)].length, 4);
  assert.ok(opf.includes('href="images/f004.png"'));
  assert.ok(get(fs, 'OEBPS/text/c5.xhtml').includes('src="../images/f004.png"'));
});

test('epubCss: 차례·표제지 제목에 장 제목 장식(밑줄 막대) 빼기, 빠진 그림 대체 글 모양', () => {
  const out = epubCss('html[data-theme=health] .book h1::after{content:"";display:block}');
  assert.ok(out.includes('html .book nav#toc h1::after{content:none;display:none}'));
  assert.ok(out.includes('html .book section.fm-title h1.fm-t::after{content:none;display:none}'));
  assert.match(out, /\.img-missing,\s*\.book \.img-remote\{[^}]*border:1px dashed/);
});

test('목록에 쓸 수 없는 role(doc-bibliography)은 빼고 나머지는 그대로', async () => {
  const { input } = epubFixture();
  const chapters = input.chapters.map(c => c.id === 'S5' ? { ...c, blocks: [{ html: '<ol class="refs" role="doc-bibliography"><li id="r1" lang="en">Writer A. Title.</li></ol>' }] } : c);
  const c5 = get(await build({ chapters }), 'OEBPS/text/c5.xhtml');
  assert.ok(c5.includes('<ol class="refs"><li id="r1" lang="en">Writer A. Title.</li></ol>'));
});

test('좁은 화면에서 표가 화면 밖으로 넘치지 않게 하는 규칙', async () => {
  const css = get(await build({}), 'OEBPS/css/book.css');
  assert.match(css, /@media \(max-width:600px\)\{[^@]*overflow-wrap:anywhere[^@]*\.nw\{white-space:normal\}\}/);
});
