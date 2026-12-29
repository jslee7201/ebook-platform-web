// EPUB 3 전자책(서점용, 리플로우) 안의 파일들을 만드는 순수 함수. 압축·자체 점검·브라우저 부분은 다른 파일
import { authorLines, people } from './people.ts';
import type { BookInfo } from './frontmatter.ts';

export type EpubChapter = { id: string; kind?: 'part' | 'front' | null; title: string; label?: string; header: string; blocks: { html: string }[] };
export type EpubInput = {
  book: BookInfo; bookId: string; chapters: EpubChapter[]; css: string;
  theme: string;                    // 디자인(medical·health…): <html data-theme>로 넣어 테마 CSS가 먹게
  keyHits: { id: string; band: string }[];
  figureFiles: string[];            // 패키지 figure_files(원래 이름)
  cover: Uint8Array | null;         // JPEG
  modified: string;                 // 'YYYY-MM-DDThh:mm:ssZ'
  toXhtml: (html: string) => string; // 브라우저 정규화(테스트에선 그대로 돌려주는 함수)
};
export type EpubFiles = { path: string; data: string | Uint8Array }[]; // 순서 유지, [0]은 mimetype

const FRONT_FIG_TITLE = '한눈에 보는 이 책';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
/** HTML 이스케이프 풀기(패키지 figure_files·data-file 이름에 씀) */
export const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }[e as string] as string));
const has = (s: unknown): s is string => typeof s === 'string' && s.trim() !== '';

// ---------- CSS ----------

/** 주석을 뺌(문자열 안은 그대로) */
function stripComments(css: string): string {
  let out = '', q = '';
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (q) { out += c; if (c === '\\') { out += css[++i] ?? ''; } else if (c === q) q = ''; continue; }
    if (c === '"' || c === "'") { q = c; out += c; continue; }
    if (c === '/' && css[i + 1] === '*') { const j = css.indexOf('*/', i + 2); i = j < 0 ? css.length : j + 1; continue; }
    out += c;
  }
  return out;
}

/** 위 단계 문장 나누기: { kind:'at-stmt', text } (예: @import …;) 또는 { prelude, body } (블록). 문자열·괄호 안의 ; { }는 무시 */
type Stmt = { prelude: string; body: string | null };
function splitStmts(css: string): Stmt[] {
  const out: Stmt[] = [];
  let i = 0, start = 0;
  const n = css.length;
  while (i < n) {
    const c = css[i];
    if (c === '"' || c === "'") { i = skipString(css, i); continue; }
    if (c === '(') { i = skipParens(css, i); continue; }
    if (c === ';') { const t = css.slice(start, i).trim(); if (t) out.push({ prelude: t, body: null }); start = ++i; continue; }
    if (c === '{') {
      const prelude = css.slice(start, i).trim();
      let depth = 1, j = i + 1;
      while (j < n && depth > 0) {
        const d = css[j];
        if (d === '"' || d === "'") { j = skipString(css, j); continue; }
        if (d === '(') { j = skipParens(css, j); continue; }
        if (d === '{') depth++; else if (d === '}') depth--;
        j++;
      }
      out.push({ prelude, body: css.slice(i + 1, depth === 0 ? j - 1 : j) });
      start = i = j; continue;
    }
    if (c === '}') { start = ++i; continue; }   // 짝 없는 닫는 괄호는 버림
    i++;
  }
  const t = css.slice(start).trim();
  if (t) out.push({ prelude: t, body: null });
  return out;
}
function skipString(s: string, i: number): number {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) { if (s[j] === '\\') { j++; continue; } if (s[j] === q) return j + 1; }
  return s.length;
}
function skipParens(s: string, i: number): number {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'") { j = skipString(s, j) - 1; continue; }
    if (c === '(') depth++; else if (c === ')') { depth--; if (depth === 0) return j + 1; }
  }
  return s.length;
}
/** 선택자 목록을 위 단계 쉼표로 나눔(:has(a, b) 안 쉼표는 그대로) */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") { i = skipString(s, i) - 1; continue; }
    if (c === '(') { i = skipParens(s, i) - 1; continue; }
    if (c === sep) { out.push(s.slice(start, i)); start = i + 1; }
  }
  out.push(s.slice(start));
  return out;
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
/** 선언 하나 정리: 빼면 null */
function cleanDecl(d: string): string | null {
  const k = d.indexOf(':');
  if (k < 0) return null;
  const prop = d.slice(0, k).trim(), val = d.slice(k + 1).trim();
  const p = prop.toLowerCase();
  if (/^break-(before|after|inside)$/.test(p) || p === 'page' || p === 'string-set') return null;
  if (p === 'position' && /running\s*\(/i.test(val)) return null;
  if (/https?:\/\//i.test(val) || /@import/i.test(val)) return null;
  if ((p === 'font-family' || (p.startsWith('--') && p.includes('font'))) && !/var\s*\(/i.test(val)) {
    const last = splitTop(val, ',').pop()!.trim().toLowerCase();
    if (GENERIC.has(last)) return `${prop}:${last}`;
  }
  return `${prop}:${val}`;
}

function cleanCss(css: string): string {
  let out = '';
  for (const s of splitStmts(css)) {
    const pre = s.prelude;
    if (s.body === null) continue;   // @import·@charset 등 블록 없는 문장은 모두 뺌
    if (pre.startsWith('@')) {
      const name = /^@([\w-]+)/.exec(pre)?.[1]?.toLowerCase() || '';
      if (name === 'page' || name === 'font-face' || /^top-|^bottom-|^left-|^right-/.test(name)) continue;
      if (name === 'media' || name === 'supports' || name === 'layer' || name === 'container') {
        const inner = cleanCss(s.body);
        if (inner) out += `${pre}{${inner}}`;
        continue;
      }
      if (/https?:\/\//i.test(s.body)) continue;
      out += `${pre}{${s.body}}`;   // @keyframes 등은 그대로
      continue;
    }
    const sels = splitTop(pre, ',').map(x => x.trim()).filter(x => x && !x.includes('.pagedjs_'));
    if (!sels.length) continue;
    const decls = splitTop(s.body, ';').map(x => x.trim()).filter(Boolean).map(cleanDecl).filter((x): x is string => x !== null);
    if (!decls.length) continue;
    out += `${sels.join(',')}{${decls.join(';')}}`;
  }
  return out;
}

/** EPUB용 CSS: Paged.js 전용 규칙·원격 자원·웹 글꼴을 빼고, 눈에 안 보이는 제목·중요 장 표시 규칙을 덧붙임 */
export function epubCss(css: string): string {
  return cleanCss(stripComments(css)) +
    '.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}' +
    '.key-mark{margin:0 0 .6em;font-weight:700;font-size:.9em;color:var(--accent,#333)}' +
    'img{max-width:100%;height:auto}' +
    // 휴대전화처럼 좁은 화면: 쪽을 넘기는 읽기 앱은 옆으로 밀 수 없어, 넘치는 표의 끝 칸이 잘림 → 글자를 줄이고 낱말 안에서도 줄을 바꿔 화면 안에 넣음
    '@media (max-width:600px){.book table{font-size:.7em;line-height:1.45}.book th,.book td{padding:.4em .35em;overflow-wrap:anywhere}.book td .nw{white-space:normal}}' +
    // 차례·표제지 제목은 장 제목이 아님: 테마의 장 제목 장식(h1::after 막대)·크기 빼기
    'html .book nav#toc h1{font-size:1.5em;margin:0 0 1em;color:inherit}' +
    'html .book nav#toc h1::after{content:none;display:none}' +
    'html .book section.fm-title h1.fm-t{text-align:center;color:inherit}' +
    'html .book section.fm-title h1.fm-t::after{content:none;display:none}' +
    // 받지 못한 그림·원격 그림 자리: 대체 글을 점선 상자로
    '.book .img-missing,.book .img-remote{display:block;margin:1em 0;padding:.8em 1em;border:1px dashed #999;color:#555;font-size:.9em;text-align:center;text-indent:0}';
}

// ---------- 이름·형식 ----------

/** 책 id → 고정 UUID(SHA-1, v5 형식 흉내) */
export async function uuidFromId(id: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(id))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

const extOf = (name: string) => { const m = /\.([A-Za-z0-9]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; };

/** 원래 그림 파일 이름 → EPUB 안 ASCII 이름(f001.png…, 차례 번호, 확장자 소문자) */
export function imageNames(files: string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const f of files) {
    if (m.has(f)) continue;
    const e = extOf(f);
    m.set(f, `f${String(m.size + 1).padStart(3, '0')}${e ? '.' + e : ''}`);
  }
  return m;
}

/** 확장자로 manifest 형식. 지원하지 않는 형식은 null */
export function mediaType(name: string): string | null {
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml' } as Record<string, string>)[extOf(name)] ?? null;
}

// ---------- XHTML ----------

/** 내용 문서 하나. 패키지·테마 CSS가 '.book …'·'html[data-theme=…] .book …'로 묶여 있어 html에 data-theme, body에 class="book" */
function xhtmlDoc(lang: string, theme: string, title: string, cssHref: string, body: string): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n' +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}" data-theme="${esc(theme)}">\n` +
    `<head><meta charset="UTF-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="${cssHref}"/></head>\n` +
    `<body class="book">\n${body}\n</body>\n</html>\n`;
}

/** 원격 자원 빼기: http(s) 그림은 대체 글만 남기고, 원격 동영상·iframe·스크립트 등은 통째로 뺌. 바깥 링크(<a href>)는 둠 */
const REMOTE = /\s(?:src|data)="(?:https?:)?\/\//i;
function stripRemote(html: string): string {
  return html
    .replace(/(<[ou]l\b[^>]*?)\srole="doc-bibliography"/g, '$1')   // 목록 태그에는 쓸 수 없는 role(EPUBCheck RSC-005). 이미 만든 패키지에도 있음
    .replace(/<(video|audio|iframe|object|script)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi, m => REMOTE.test(m) ? '' : m)
    .replace(/<(?:source|embed)\b[^>]*>/gi, m => REMOTE.test(m) ? '' : m)
    .replace(/<img\b[^>]*>/gi, tag => {
      if (!/\ssrc="(?:https?:)?\/\//i.test(tag)) return tag;
      const alt = /\salt="([^"]*)"/.exec(tag)?.[1] ?? '';
      return alt.trim() ? `<span class="img-remote">${alt}</span>` : '';
    });
}

/** id 값을 XML 이름에 맞게: 공백·쓸 수 없는 ASCII 글자는 -, 숫자·-·.로 시작하면 id- 붙임 */
function cleanId(id: string): string {
  let t = id.trim().replace(/[\s\x00-\x2c\x2f\x3a-\x40\x5b-\x5e\x60\x7b-\x7f]/g, '-');
  if (!t || /^[0-9.-]/.test(t)) t = 'id-' + t;
  return t;
}
/** 한 파일 안 id 정리: 이름 고치고, 뒤에 또 나온 같은 id는 -2·-3… 원래 id → 첫 번째 새 id 표를 돌려줌 */
function fixIds(html: string): { html: string; map: Map<string, string> } {
  const raw = [...html.matchAll(/\sid="([^"]*)"/g)].map(m => cleanId(unesc(m[1])));
  const all = new Set(raw), used = new Set<string>(), map = new Map<string, string>();
  const out = html.replace(/(\sid=")([^"]*)(")/g, (_, a, v, b) => {
    const base = cleanId(unesc(v));
    let id = base;
    if (used.has(id)) { let k = 2; while (used.has(`${base}-${k}`) || all.has(`${base}-${k}`)) k++; id = `${base}-${k}`; }
    used.add(id);
    if (!map.has(unesc(v))) map.set(unesc(v), id);
    return a + esc(id) + b;
  });
  return { html: out, map };
}

/** 차례 글자: 부 쪽(번호 표식이 있으면)·번호 있는 장(data-label)은 '1부 원인'·'1장 제목', 아니면 제목만 */
function navText(c: EpubChapter): string {
  if (c.kind === 'front') return FRONT_FIG_TITLE;
  const no = /<div class="chap-no">([^<]*)<\/div>/.exec(c.header)?.[1];
  const prefixed = c.kind === 'part' ? !!no : /\sdata-label="/.test(c.header);
  const title = (c.title || '').trim();
  const t = prefixed && no && no.trim() ? `${unesc(no).trim()} ${title}`.trim() : title;
  return t || (no ? unesc(no).trim() : '');
}

type Doc = { ch: EpubChapter; file: string; id: string; nav: string; html: string; ids: Map<string, string> };

export async function buildEpub(input: EpubInput, images: Map<string, Uint8Array>): Promise<EpubFiles> {
  const { book, chapters, toXhtml, theme } = input;
  const lang = book.lang;
  const files: EpubFiles = [{ path: 'mimetype', data: 'application/epub+zip' }];
  const isbn = has(book.isbn) ? book.isbn.replace(/[^0-9Xx]/g, '').toUpperCase() : '';   // ISBN-10 끝 확인 글자 X는 남김
  const identifier = isbn ? `urn:isbn:${isbn}` : `urn:uuid:${await uuidFromId(input.bookId)}`;
  const keyBand = new Map(input.keyHits.map(k => [k.id, k.band]));

  // 그림 이름: figure_files 순서, 블록에만 있는 이름은 뒤에
  const blockFiles = chapters.flatMap(c => c.blocks).flatMap(b => [...b.html.matchAll(/data-file="([^"]*)"/g)].map(m => unesc(m[1])));
  const names = imageNames([...input.figureFiles.map(unesc), ...blockFiles]);   // figure_files도 HTML 이스케이프돼 있음

  // 장 파일 이름·내용(정규화 뒤)
  let n = 0;
  const docs: Doc[] = chapters.map(ch => {
    const front = ch.kind === 'front';
    const file = front ? 'front-fig.xhtml' : `c${++n}.xhtml`;
    let header = toXhtml(ch.header);
    if (!/<h1[\s>]/.test(header)) {
      const h1 = `<h1 class="sr-only">${esc(front ? FRONT_FIG_TITLE : navText(ch) || book.title)}</h1>`;
      header = /<\/header>\s*$/.test(header) ? header.replace(/<\/header>\s*$/, h1 + '</header>') : h1 + header;
    }
    const band = keyBand.get(ch.id);
    const mark = band !== undefined && !front && ch.kind !== 'part' ? `<p class="key-mark">★ 꼭 먼저 읽을 장 · ${esc(band)}</p>` : '';
    const body = ch.blocks.map(b => toXhtml(b.html)).join('\n');
    const type = ch.kind === 'part' ? 'epub:type="part"' : front ? 'epub:type="frontmatter"' : 'epub:type="chapter" role="doc-chapter"';
    // article.chapter 안에 header를 바로 둠: 패키지 CSS의 'article.chapter:has(> header#S5)' 같은 선택자가 맞게(조판 화면과 같은 구조)
    const { html, map } = fixIds(stripRemote(`<section ${type}>\n<article class="chapter">\n${mark}${header}\n${body}\n</article>\n</section>`));
    return { ch, file, id: front ? 'front-fig' : file.replace('.xhtml', ''), nav: navText(ch), html, ids: map };
  });

  // 원래 id → 파일·새 id(장 사이 링크용, 처음 나온 곳)
  const idFile = new Map<string, { file: string; id: string }>();
  for (const d of docs) for (const [orig, id] of d.ids) if (!idFile.has(orig)) idFile.set(orig, { file: d.file, id });

  const fixImgs = (html: string) => html.replace(/<img\b[^>]*>/g, tag => {
    const df = /\sdata-file="([^"]*)"/.exec(tag);
    if (!df) return tag;
    const orig = unesc(df[1]), nm = names.get(orig);
    if (!nm || !images.has(orig)) {   // 받지 못한 그림: <img>는 빼고 대체 글만(자체 점검이 '빠진 그림 파일'로 알림)
      const alt = /\salt="([^"]*)"/.exec(tag)?.[1] ?? '';
      return alt.trim() ? `<span class="img-missing">${alt}</span>` : '';
    }
    const src = `src="../images/${nm}"`;
    return /\ssrc="[^"]*"/.test(tag) ? tag.replace(/\ssrc="[^"]*"/, ' ' + src) : tag.replace(/^<img\b/, `<img ${src}`);
  });
  const fixLinks = (html: string) => html.replace(/<a\b([^>]*?)\shref="#([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g, (_, a, id, b, text) => {
    const t = idFile.get(unesc(id));
    return t ? `<a${a} href="${t.file}#${esc(t.id)}"${b}>${text}</a>` : text;
  });

  // ---- 파일들 ----
  files.push({ path: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/package.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n' });

  type Item = { id: string; href: string; type: string; props?: string; spine?: boolean };
  const items: Item[] = [];
  const add = (path: string, data: string | Uint8Array, item: Omit<Item, 'href'>) => { files.push({ path: 'OEBPS/' + path, data }); items.push({ ...item, href: path }); };

  const contentFiles: { path: string; data: string; id: string; spine: boolean; props?: string }[] = [];
  if (input.cover) {
    contentFiles.push({ path: 'cover.xhtml', id: 'cover', spine: true, data: xhtmlDoc(lang, theme, book.title, 'css/book.css',
      `<section epub:type="cover" class="cover-page"><img src="images/cover.jpg" alt="${esc(book.title)}"/></section>`) });
  }
  const fm = [`<h1 class="fm-t">${esc(book.title)}</h1>`];
  if (has(book.subtitle)) fm.push(`<p class="fm-sub">${esc(book.subtitle)}</p>`);
  if (has(book.author_line)) fm.push(`<p class="fm-author">${authorLines(book.author_line as string).map(esc).join('<br/>')}</p>`);
  if (has(book.imprint)) fm.push(`<p class="fm-imprint">${esc(book.imprint)}</p>`);
  if (has(book.isbn)) fm.push(`<p class="fm-isbn">ISBN ${esc(book.isbn)}</p>`);
  contentFiles.push({ path: 'front.xhtml', id: 'front', spine: true, data: xhtmlDoc(lang, theme, book.title, 'css/book.css', `<section epub:type="titlepage" class="fm fm-title">\n${fm.join('\n')}\n</section>`) });
  for (const d of docs) contentFiles.push({ path: 'text/' + d.file, id: d.id, spine: true, data: xhtmlDoc(lang, theme, d.nav || book.title, '../css/book.css', fixLinks(fixImgs(d.html))) });

  // 차례: 부 아래 장을 들여 넣음(부 앞의 장·F0는 1단)
  type Node = { label: string; href: string; kids: Node[] };
  const tree: Node[] = [];
  let part: Node | null = null;
  for (const d of docs) {
    const node: Node = { label: d.nav || book.title, href: 'text/' + d.file, kids: [] };
    if (d.ch.kind === 'part') { tree.push(node); part = node; }
    else if (d.ch.kind === 'front' || !part) tree.push(node);
    else part.kids.push(node);
  }
  if (!tree.length) tree.push({ label: book.title, href: 'front.xhtml', kids: [] });   // 장이 없어도 빈 <ol>은 만들지 않음
  const navOl = (ns: Node[]): string => `<ol>${ns.map(x => `<li><a href="${x.href}">${esc(x.label)}</a>${x.kids.length ? navOl(x.kids) : ''}</li>`).join('')}</ol>`;
  const tocHead = lang === 'en' ? 'Contents' : '차례';
  const firstBody = docs.find(d => d.ch.kind !== 'front');
  const landmarks = [
    input.cover ? `<li><a epub:type="cover" href="cover.xhtml">${lang === 'en' ? 'Cover' : '표지'}</a></li>` : '',
    `<li><a epub:type="toc" href="nav.xhtml">${tocHead}</a></li>`,
    firstBody ? `<li><a epub:type="bodymatter" href="text/${firstBody.file}">${lang === 'en' ? 'Start of content' : '본문 시작'}</a></li>` : '',
  ].join('');
  const nav = xhtmlDoc(lang, theme, book.title, 'css/book.css',
    `<nav epub:type="toc" id="toc" role="doc-toc"><h1>${tocHead}</h1>${navOl(tree)}</nav>\n` +
    `<nav epub:type="landmarks" id="landmarks" hidden="hidden"><h2>${lang === 'en' ? 'Landmarks' : '바로 가기'}</h2><ol>${landmarks}</ol></nav>`);

  let order = 0;
  const navPoints = (ns: Node[]): string => ns.map(x => { const o = ++order; return `<navPoint id="np-${o}" playOrder="${o}"><navLabel><text>${esc(x.label)}</text></navLabel><content src="${x.href}"/>${navPoints(x.kids)}</navPoint>`; }).join('');
  const depth = tree.some(x => x.kids.length) ? 2 : 1;
  const ncx = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${lang}">\n` +
    `<head><meta name="dtb:uid" content="${esc(identifier)}"/><meta name="dtb:depth" content="${depth}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>\n` +
    `<docTitle><text>${esc(book.title)}</text></docTitle>\n<navMap>${navPoints(tree)}</navMap>\n</ncx>\n`;

  // manifest 순서: 내용 파일(spine 순서) → nav·ncx·css → 표지 그림 → 그림
  for (const c of contentFiles) add(c.path, c.data, { id: c.id, type: 'application/xhtml+xml', spine: c.spine });
  add('nav.xhtml', nav, { id: 'nav', type: 'application/xhtml+xml', props: 'nav' });
  add('toc.ncx', ncx, { id: 'ncx', type: 'application/x-dtbncx+xml' });
  add('css/book.css', epubCss(input.css), { id: 'css', type: 'text/css' });
  if (input.cover) add('images/cover.jpg', input.cover, { id: 'cover-img', type: 'image/jpeg', props: 'cover-image' });
  let k = 0;
  for (const [orig, nm] of names) {
    const bytes = images.get(orig);
    if (!bytes) continue;   // 받지 못한 그림: 빼고 계속(자체 점검이 '빠진 그림 파일'로 알림)
    add('images/' + nm, bytes, { id: `img${++k}`, type: mediaType(nm) ?? 'application/octet-stream' });
  }

  const a11ySummary = lang === 'en'
    ? 'Reflowable text with a table of contents and headings for navigation. Images have short text descriptions.'
    : '글자 크기를 바꿀 수 있는 리플로우 전자책입니다. 차례와 제목 단계로 이동할 수 있고, 그림에는 짧은 대체 글이 있습니다.';
  const meta = [
    `<dc:identifier id="bookid">${esc(identifier)}</dc:identifier>`,
    `<dc:title>${esc(book.title)}</dc:title>`,
    ...people(book.author_line ?? '').flatMap((p, i) => {   // 역자·편자는 저자로 잡히지 않게 contributor로
      if (!p.role) return [`<dc:creator>${esc(p.name)}</dc:creator>`];
      const tag = p.role === 'aut' ? 'dc:creator' : 'dc:contributor';
      return [`<${tag} id="p${i + 1}">${esc(p.name)}</${tag}>`, `<meta refines="#p${i + 1}" property="role" scheme="marc:relators">${p.role}</meta>`];
    }),
    has(book.imprint) ? `<dc:publisher>${esc(book.imprint)}</dc:publisher>` : '',
    `<dc:language>${lang}</dc:language>`,
    `<meta property="dcterms:modified">${esc(input.modified)}</meta>`,
    '<meta property="schema:accessMode">textual</meta>',
    '<meta property="schema:accessMode">visual</meta>',
    '<meta property="schema:accessModeSufficient">textual</meta>',
    ...['tableOfContents', 'readingOrder', 'alternativeText', 'structuralNavigation'].map(f => `<meta property="schema:accessibilityFeature">${f}</meta>`),
    '<meta property="schema:accessibilityHazard">none</meta>',
    `<meta property="schema:accessibilitySummary">${esc(a11ySummary)}</meta>`,
    input.cover ? '<meta name="cover" content="cover-img"/>' : '',
  ].filter(Boolean).map(s => '    ' + s).join('\n');
  const manifest = items.map(i => `    <item id="${i.id}" href="${esc(i.href)}" media-type="${i.type}"${i.props ? ` properties="${i.props}"` : ''}/>`).join('\n');
  // nav는 바로 가기(landmarks)의 차례 링크가 가리키므로 spine에 넣되 읽는 순서에선 뺌(linear="no"), 표지 다음
  const spineRefs = items.filter(i => i.spine).map(i => `    <itemref idref="${i.id}"/>`);
  spineRefs.splice(input.cover ? 1 : 0, 0, '    <itemref idref="nav" linear="no"/>');
  const spine = spineRefs.join('\n');
  const opf = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">\n` +
    `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n${meta}\n  </metadata>\n` +
    `  <manifest>\n${manifest}\n  </manifest>\n` +
    `  <spine toc="ncx">\n${spine}\n  </spine>\n</package>\n`;
  files.splice(2, 0, { path: 'OEBPS/package.opf', data: opf });
  return files;
}
