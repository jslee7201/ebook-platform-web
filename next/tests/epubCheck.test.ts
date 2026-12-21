import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEpub } from '../lib/epub.ts';
import type { EpubFiles } from '../lib/epub.ts';
import { checkEpub, zipEpub } from '../lib/epubCheck.ts';
import { epubFixture } from './epubFixture.ts';

const NAMES = ['mimetype 첫 파일', '올바른 XML', 'manifest 파일 모두 있음', '없는 파일 참조 없음', '차례', '언어 표시', '표지', '그림 대체 글', '제목 단계', '접근성 메타데이터', '빠진 그림 파일', '전체 크기', '그림 형식', '원격 자원', '중복 id', '저자 정보'];
const okXml = () => true;
const get = (items: ReturnType<typeof checkEpub>, name: string) => { const i = items.find(x => x.name === name); assert.ok(i, `항목 없음: ${name}`); return i!; };
const build = async () => { const { input, images } = epubFixture(); return buildEpub(input, images); };
const edit = (files: EpubFiles, path: string, fn: (s: string) => string): EpubFiles =>
  files.map(f => f.path === path ? { path, data: fn(f.data as string) } : f);

test('가짜 책: 모든 항목 ok, 이름 정확', async () => {
  const items = checkEpub(await build(), { missingImages: [], isXml: okXml });
  assert.deepEqual(items.map(i => i.name), NAMES);
  for (const i of items) assert.equal(i.ok, true, `${i.name}: ${i.detail}`);
});

test('빠진 그림 파일: 오류, 이름 표시', async () => {
  const i = get(checkEpub(await build(), { missingImages: ['그림 9.png'], isXml: okXml }), '빠진 그림 파일');
  assert.equal(i.ok, false); assert.equal(i.level, 'error'); assert.match(i.detail!, /그림 9\.png/);
});

test('받지 못한 그림: manifest에서 빠지고 빠진 그림 파일만 걸림', async () => {
  const { input, images } = epubFixture();
  images.delete('그림 1.png');
  const items = checkEpub(await buildEpub(input, images), { missingImages: ['그림 1.png'], isXml: okXml });
  assert.equal(get(items, '없는 파일 참조 없음').ok, true);   // 받지 못한 그림의 <img>는 빼므로 참조는 깨지지 않음
  assert.equal(get(items, '빠진 그림 파일').ok, false);
});

test('빈 alt: 그림 대체 글 경고', async () => {
  const files = edit(await build(), 'OEBPS/text/c2.xhtml', s => s.replace(/alt="[^"]*"/, 'alt=""'));
  const i = get(checkEpub(files, { missingImages: [], isXml: okXml }), '그림 대체 글');
  assert.equal(i.ok, false); assert.equal(i.level, 'warn');
});

test('isXml 실패: 올바른 XML 오류, 경로 표시', async () => {
  const i = get(checkEpub(await build(), { missingImages: [], isXml: (s: string) => !s.includes('둘째 장</h1>') }), '올바른 XML');
  assert.equal(i.ok, false); assert.equal(i.level, 'error'); assert.match(i.detail!, /OEBPS\/text\/c3\.xhtml/);
});

test('h1 다음 h3: 제목 단계 경고', async () => {
  const files = edit(await build(), 'OEBPS/text/c2.xhtml', s => s.replace('<h2>가짜 절</h2>', '<h3>가짜 절</h3>'));
  const i = get(checkEpub(files, { missingImages: [], isXml: okXml }), '제목 단계');
  assert.equal(i.ok, false); assert.equal(i.level, 'warn'); assert.match(i.detail!, /c2\.xhtml/);
});

test('전체 크기 100MB 초과: 경고', async () => {
  const files: EpubFiles = [...(await build()), { path: 'OEBPS/images/big.png', data: new Uint8Array(100 * 1024 * 1024 + 1) }];
  const i = get(checkEpub(files, { missingImages: [], isXml: okXml }), '전체 크기');
  assert.equal(i.ok, false); assert.equal(i.level, 'warn');
});

test('mimetype이 첫 파일이 아니면 오류', async () => {
  const files = [...(await build())]; files.push(files.shift()!);
  assert.equal(get(checkEpub(files, { missingImages: [], isXml: okXml }), 'mimetype 첫 파일').ok, false);
});

test('manifest에 있는데 파일이 없으면 오류', async () => {
  const files = (await build()).filter(f => f.path !== 'OEBPS/text/c2.xhtml');
  const i = get(checkEpub(files, { missingImages: [], isXml: okXml }), 'manifest 파일 모두 있음');
  assert.equal(i.ok, false); assert.match(i.detail!, /text\/c2\.xhtml/);
});

test('상대 경로 참조 풀이: 없는 그림, #·mailto·data 건너뜀', async () => {
  const files = edit(await build(), 'OEBPS/text/c2.xhtml', s => s.replace('<h2>', '<p><a href="#x">a</a><a href="mailto:a@b.c">m</a><img src="data:image/png;base64,AA" alt="d"/><img src="../images/nope.png#f" alt="n"/></p><h2>'));
  const i = get(checkEpub(files, { missingImages: [], isXml: okXml }), '없는 파일 참조 없음');
  assert.equal(i.ok, false); assert.match(i.detail!, /nope\.png/); assert.doesNotMatch(i.detail!, /mailto|data:/);
});

test('지원하지 않는 그림 형식: 그림 형식 오류', async () => {
  const { input, images } = epubFixture({ figureFiles: ['앞 1.png', '그림 1.png', 'photo B.JPG', 'x.webp'] });
  images.set('x.webp', new Uint8Array([1]));
  const i = get(checkEpub(await buildEpub(input, images), { missingImages: [], isXml: okXml }), '그림 형식');
  assert.equal(i.ok, false); assert.equal(i.level, 'error'); assert.match(i.detail!, /images\/f004\.webp/);
});

test('zipEpub: mimetype 첫 항목, 무압축, 나머지 압축, 다시 열림', async () => {
  const files = await build();
  const z = await zipEpub(files);
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  assert.equal(dv.getUint16(8, true), 0);                       // STORE
  const nameLen = dv.getUint16(26, true), extraLen = dv.getUint16(28, true);
  assert.equal(new TextDecoder().decode(z.slice(30, 30 + nameLen)), 'mimetype');
  assert.equal(extraLen, 0);
  assert.equal(new TextDecoder().decode(z.slice(30 + nameLen, 30 + nameLen + 20)), 'application/epub+zip');
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(z);
  assert.equal(Object.keys(zip.files)[0], 'mimetype');
  assert.equal(Object.keys(zip.files).length, files.length);     // 폴더 항목 없음
  assert.equal(await zip.file('OEBPS/css/book.css')!.async('string'), files.find(f => f.path === 'OEBPS/css/book.css')!.data);
});

test('원격 자원: XHTML의 http src·link, CSS의 url(http)·@import는 오류', async () => {
  const base = await build();
  const check = (files: EpubFiles) => get(checkEpub(files, { missingImages: [], isXml: okXml }), '원격 자원');
  assert.equal(check(base).ok, true);
  let i = check(edit(base, 'OEBPS/text/c2.xhtml', s => s.replace('<h2>', '<img src="https://x.example/q.png" alt="q"/><h2>')));
  assert.equal(i.ok, false); assert.equal(i.level, 'error'); assert.match(i.detail!, /c2\.xhtml/);
  i = check(edit(base, 'OEBPS/text/c3.xhtml', s => s.replace('</head>', '<link rel="stylesheet" href="http://x.example/a.css"/></head>')));
  assert.equal(i.ok, false); assert.match(i.detail!, /c3\.xhtml/);
  i = check(edit(base, 'OEBPS/css/book.css', s => s + '.a{background:url("https://x.example/b.png")}'));
  assert.equal(i.ok, false); assert.match(i.detail!, /book\.css/);
  i = check(edit(base, 'OEBPS/css/book.css', s => '@import "x.css";' + s));
  assert.equal(i.ok, false);
  assert.equal(check(edit(base, 'OEBPS/text/c2.xhtml', s => s.replace('<h2>', '<p><a href="https://x.example">바깥 링크</a></p><h2>'))).ok, true);   // 바깥 링크는 괜찮음
});

test('중복 id: 한 파일 안에 같은 id가 두 번이면 오류', async () => {
  const base = await build();
  const check = (files: EpubFiles) => get(checkEpub(files, { missingImages: [], isXml: okXml }), '중복 id');
  assert.equal(check(base).ok, true);
  const i = check(edit(base, 'OEBPS/text/c3.xhtml', s => s.replace('<p>또 다른', '<p id="fig-S2-F1">또 다른')));
  assert.equal(i.ok, false); assert.equal(i.level, 'error'); assert.match(i.detail!, /c3\.xhtml.*fig-S2-F1/);
});

test('저자 없음: 저자 정보 경고(서점 납품에 필요)', async () => {
  const { input, images } = epubFixture();
  input.book = { ...input.book, author_line: '' };
  const i = get(checkEpub(await buildEpub(input, images), { missingImages: [], isXml: okXml }), '저자 정보');
  assert.equal(i.ok, false); assert.equal(i.level, 'warn'); assert.match(i.detail!, /저자/);
});
