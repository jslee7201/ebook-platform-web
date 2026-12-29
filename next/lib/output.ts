// 조판 엔진(lib/engine/layoutengine.js)이 만든 HTML에 출력용 장식을 덧붙임 (순수 함수, 테스트 대상)
// 엔진은 고치지 않음: 에세이 테마 CSS는 엔진 결과 문자열의 </style> 앞에 넣거나(decorate),
// 엔진 안에서 buildHtml을 다시 부르는 optimize에는 pkg.css 뒤에 붙여서(essayPkg) 넘김.
// 두 자리가 달라도 결과가 같도록, 모든 규칙을 html[data-theme=essay]로 시작해
// 엔진 CSS(:root 변수, .book:not(.memo) 규칙)보다 항상 구체성이 높게 씀 → 순서와 무관하게 이김.

import { frontMatterHtml, type BookInfo, type Heading } from './frontmatter.ts';
import { accentOf, DEFAULT_ACCENT } from './cover.ts';
import { hasTableHead, REPEAT_HEAD_SCRIPT } from './tablehead.ts';

const E = 'html[data-theme=essay]';

// 의학·건강 에세이: 본문·제목 명조, 줄 간격 1.75, 장 시작은 본문 높이의 1/3 아래에 큰 제목,
// 머리글 없음(쪽 번호만 아래 가운데 — 엔진 기본), 포인트 색 하나(--accent), 그림은 본문 폭 안
export const ESSAY_CSS =
  `${E}{--accent:${DEFAULT_ACCENT};--accent2:${DEFAULT_ACCENT};--quote-bg:#f7f3ef;--rule-style:1px solid;--body-font:"Noto Serif KR","Nanum Myeongjo",serif;--head-font:"Noto Serif KR","Nanum Myeongjo",serif}` +
  `${E} .book{--base:10pt;--lh:1.75}` +
  `${E} .book p{text-align:justify;text-indent:1em}` +
  `${E} .book .chap-open{border-bottom:0;padding:calc((var(--ph, 225mm) - var(--mt, 20mm) - var(--mb, 20mm)) / 3) 0 0;margin:0 0 3em}` +
  `${E} .book .chap-no{color:var(--accent);font-weight:400;font-size:.8em;letter-spacing:.3em}` +
  `${E} .book .chap-open h1{font-size:2em;line-height:1.4;font-weight:700;color:var(--ink);margin:.6em 0 0}` +
  `${E} .book .chap-open h1::after{content:'';display:block;width:12mm;height:.6pt;background:var(--accent);margin-top:6mm}` +
  `${E} .book h2{border:0;border-radius:0;background:none;color:var(--accent);padding:0;font-size:1.15em;margin:2em 0 .8em}` +
  `${E} .book h3{color:var(--ink2);font-size:1em}` +
  `${E} .book figure{margin:1.4em 0;padding:0;background:none;border:0;border-radius:0;max-width:100%}` +
  `${E} .book figure img{max-width:100%;height:auto}` +
  `${E} .book figcaption{font-size:.8em;color:var(--ink2)}` +
  `${E} .book aside.box,${E} .book blockquote{background:var(--quote-bg);border:0;border-radius:0;border-left:2px solid var(--accent)}` +
  `${E} .cover{border-bottom:1px solid var(--accent)}`;

/** 에세이 CSS. 책의 포인트 색(표지와 같은 검증 규칙)이 있으면 그 색, 없거나 올바르지 않으면 기본색 */
export function essayCss(accent?: string): string {
  const a = accentOf(accent);
  return a === DEFAULT_ACCENT ? ESSAY_CSS : ESSAY_CSS.replace(`--accent:${DEFAULT_ACCENT};--accent2:${DEFAULT_ACCENT};`, `--accent:${a};--accent2:${a};`);
}

// ---------- 건강 테마 ----------
// 건강 실용서(4~50대 독자): 고운바탕 본문, 고운돋움 대화, 주아 소제목 + 뇌 아이콘, 11pt / 줄 간격 1.9.
// 뇌 아이콘: Lucide 'brain' (https://lucide.dev, ISC 라이선스). 마스크로 쓰므로 색은 --accent2.
const H = 'html[data-theme=health]';

export const HEALTH_FONT_LINK =
  '<link href="https://fonts.googleapis.com/css2?family=Gowun+Batang:wght@400;700&family=Gowun+Dodum&family=Jua&display=swap" rel="stylesheet">';

const BRAIN_PATHS = [
  'M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z',
  'M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z',
  'M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4',
  'M17.599 6.5a3 3 0 0 0 .399-1.375',
  'M6.003 5.125A3 3 0 0 0 6.401 6.5',
  'M3.477 10.896a4 4 0 0 1 .585-.396',
  'M19.938 10.5a4 4 0 0 1 .585.396',
  'M6 18a4 4 0 0 1-1.967-.516',
  'M19.967 17.484A4 4 0 0 1 18 18',
];
const BRAIN_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
  BRAIN_PATHS.map(d => `<path d='${d}'/>`).join('') +
  '</svg>';
const BRAIN_URL = `url("data:image/svg+xml,${encodeURIComponent(BRAIN_SVG)}")`;

export const HEALTH_CSS =
  `${H}{--body-font:"Gowun Batang","Noto Serif KR",serif;--dialog-font:"Gowun Dodum","Noto Sans KR",sans-serif;--tint-bg:#eef7f1;--dialog-ink:#1d5f7a}` +
  // Paged.js는 선택자를 쉼표로 나누므로 :has() 안에 쉼표를 쓰지 않는다.
  // 부 표제지 쪽과 바로 뒤 글 없는 쪽(다음 장을 오른쪽에서 시작하려고 비운 쪽)은 연한 바탕(인쇄에서도 색이 나오게)
  `${H} .pagedjs_page:has(.part-open),${H} .pagedjs_page:has(.part-open)+.pagedjs_page:not(:has(p)):not(:has(h1)):not(:has(h2)):not(:has(h3)):not(:has(figure)):not(:has(li)):not(:has(table)):not(:has(aside)){background:var(--tint-bg);-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
  `${H} .book p.dialog{color:var(--dialog-ink)}` +
  `${H} .book{--base:11pt;--lh:1.9}` +
  `${H} .book p{margin-bottom:1.05em}` +
  `${H} .book h2{font-family:"Jua","Noto Sans KR",sans-serif;font-weight:400;border:0;border-left:0;padding-left:0;display:flex;align-items:center;gap:.4em}` +
  `${H} .book h2::before{content:'';flex:none;width:1.15em;height:1.15em;background:var(--accent2);-webkit-mask:${BRAIN_URL} center/contain no-repeat;mask:${BRAIN_URL} center/contain no-repeat}`;

// ---------- 중요 장 가장자리 색띠 ----------
export type KeyChapter = { title: string; band: string };

/** 설정의 제목으로 패키지 장을 찾음. 부(kind==='part')는 제외, 앞뒤 공백을 뺀 제목이 같으면 일치(같은 제목 여러 장 모두). 못 찾은 제목은 missing */
export function matchKeyChapters(chapters: { id: string; title: string; kind?: string | null }[], keys: KeyChapter[]): { hits: { id: string; band: string }[]; missing: string[] } {
  const hits: { id: string; band: string; at: number }[] = [], missing: string[] = [];
  for (const k of keys) {
    const t = (k.title || '').trim();
    let found = false;
    chapters.forEach((c, at) => {
      if (c.kind === 'part' || (c.title || '').trim() !== t || hits.some(h => h.id === c.id)) return;
      hits.push({ id: c.id, band: k.band, at }); found = true;
    });
    if (!found) missing.push(k.title);
  }
  // 책 순서로(계단식 탭이 위에서 아래로 차례대로 놓이게)
  return { hits: hits.sort((a, b) => a.at - b.at).map(({ id, band }) => ({ id, band })), missing };
}

const cssStr = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');

/** 중요 장의 모든 쪽 바깥 가장자리 탭 CSS(Paged.js 이름 있는 쪽 kc-<장 id>). 선택자에 쉼표를 쓰지 않음.
 *  사전 옆면처럼 계단식: 위아래 12mm를 뺀 높이를 중요 장 수(n)로 나눠 i번째 장은 i번째 칸(최대 70mm).
 *  덮은 책 옆면에서 보이도록 진한 강조색 바탕 + 흰 글씨, 재단 여백까지 이어짐. hits는 책 순서여야 함(matchKeyChapters). */
export function keyBandCss(hits: { id: string; band: string }[]): string {
  const n = hits.length;
  return hits.map(({ id, band }, i) => {
    const pg = `.pagedjs_kc-${id}_page`;
    const side = (cls: string, edge: 'right' | 'left') =>
      `${pg}.pagedjs_${cls}_page .pagedjs_sheet{position:relative}` +
      `${pg}.pagedjs_${cls}_page .pagedjs_sheet::after{content:"${cssStr(band)}";position:absolute;top:calc(12mm + (100% - 24mm) * ${i} / ${n});height:min(70mm, calc((100% - 24mm) / ${n} - 2mm));${edge}:0;` +
      `width:calc(8mm + var(--pagedjs-bleed-${edge}, 0mm));padding-${edge}:var(--pagedjs-bleed-${edge}, 0mm);box-sizing:border-box;` +
      `display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;text-align:center;overflow:hidden;` +
      `background:var(--accent);color:#fff;font-size:9pt;font-weight:700;-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
    return `article.chapter:has(> header#${id}){page:kc-${id}}` + side('right', 'right') + side('left', 'left');
  }).join('');
}

/** 테마가 essay·health면 </style> 앞에 그 테마 CSS(health는 head 안 <style> 앞에 글꼴 link도)를 넣고, keys(색띠 CSS)가 있으면 모든 테마에서 그 뒤에 덧붙임. 둘 다 없으면 입력 그대로 */
export function decorate(html: string, o: { theme: string; accent?: string; keys?: string }): string {
  const out = decorateTheme(html, o);
  return hasTableHead(out) ? out.replace('</head>', () => REPEAT_HEAD_SCRIPT + '</head>') : out;
}
function decorateTheme(html: string, o: { theme: string; accent?: string; keys?: string }): string {
  const themed = o.theme === 'essay' || o.theme === 'health';
  if (!themed && !o.keys) return html;
  const i = html.indexOf('</style>');
  if (i < 0) return html;
  const k = o.keys || '';
  if (o.theme === 'essay') return html.slice(0, i) + essayCss(o.accent) + k + html.slice(i);
  if (!themed) return html.slice(0, i) + k + html.slice(i);
  const out = html.slice(0, i) + HEALTH_CSS + k + html.slice(i);
  const j = out.indexOf('<style');
  return j < 0 ? out : out.slice(0, j) + HEALTH_FONT_LINK + out.slice(j);
}

/** optimize(엔진 안에서 buildHtml을 부름)용: essay·health면 css(와 health는 font_link)를 덧붙인 사본, 아니면 같은 pkg 그대로 */
export function themePkg<T extends { css: string; font_link?: string }>(pkg: T, theme: string, accent?: string, keys?: string): T {
  const out = themeOnly(pkg, theme, accent, keys);
  const chapters = (pkg as { chapters?: { blocks?: { html?: string }[] }[] }).chapters || [];
  return chapters.some(c => (c.blocks || []).some(b => hasTableHead(b.html || ''))) ? { ...out, font_link: (out.font_link || '') + REPEAT_HEAD_SCRIPT } : out;
}
function themeOnly<T extends { css: string; font_link?: string }>(pkg: T, theme: string, accent?: string, keys?: string): T {
  const k = keys || '';
  if (theme === 'essay') return { ...pkg, css: pkg.css + essayCss(accent) + k };
  if (theme === 'health') return { ...pkg, css: pkg.css + HEALTH_CSS + k, font_link: (pkg.font_link || '') + HEALTH_FONT_LINK };
  return k ? { ...pkg, css: pkg.css + k } : pkg;
}
export const essayPkg = themePkg;

/** 펼침면 미리보기 모양. z = 줄이는 비율, pages = 빨간 테두리를 두를 쪽, height = 줄이기 전 전체 높이(px).
 *  body{zoom}은 쪽을 나눈 뒤 줄 높이를 다시 반올림해 쪽 끝 문단이 넘쳐 안 보였음 → 배치를 바꾸지 않는 transform으로 줄임 */
export function spreadCss(z: number, pages: number[], height: number): string {
  const shrink = z < 1 ? `html{overflow-x:hidden}body{display:flow-root}.pagedjs_pages{width:calc(100% / ${z.toFixed(3)});box-sizing:border-box;transform:scale(${z.toFixed(3)});transform-origin:0 0;margin-bottom:-${Math.round(height * (1 - z))}px}` : '';
  return `html,body{background:#5b6270!important}.pagedjs_pages{display:grid!important;grid-template-columns:repeat(2,max-content);justify-content:center;row-gap:12mm;padding:10mm 0}${shrink}` +
    `.pagedjs_page{margin:0!important;background:#fff;position:relative;box-shadow:0 2px 8px rgba(0,0,0,.35)!important}.pagedjs_first_page{grid-column:2}` +
    `.pagedjs_right_page::after{content:'';position:absolute;right:0;bottom:0;width:3mm;height:22mm;background:#ff8a65}` +
    `.pagedjs_page::before{content:attr(data-page-number);position:absolute;top:-6mm;left:0;right:0;text-align:center;color:#e3e6ec;font:9pt sans-serif}` + badPagesCss(pages);
}
export const badPagesCss = (pages: number[]) => pages.length ? pages.map(p => `.pagedjs_page[data-page-number="${p}"]`).join(',') + '{outline:3px solid #e53935;outline-offset:-3px}' : '';

/** 패키지 언어의 처음 값: 책 정보의 언어, 비어 있으면 제목에 한글이 있는지로 */
export const packageLang = (b: { language?: string | null; title?: string } | null | undefined): 'ko' | 'en' =>
  b?.language === 'en' || b?.language === 'ko' ? b.language : /[가-힣]/.test(b?.title || '') ? 'ko' : 'en';

// ---------- 출력 문서(인쇄용·PDF e-book) ----------
// 본문 미리보기 HTML(엔진 결과 + decorate)에 e-book 표지·앞부분을 <main> 바로 뒤에 넣음. 본문 HTML은 그대로.
// 앞부분은 이름 있는 쪽 front(머리·쪽 번호·메모 칸 없음). 엔진의 첫 쪽 section.cover는 반표제지 halftitle로 두고
// 오른쪽 쪽에서 시작 + 쪽 번호 1로 다시 셈 → 앞부분이 홀수 쪽이면 Paged.js가 빈 쪽을 넣어, 본문 쪽 번호·좌우·배치는 미리보기와 같음.

export type OutputMode = 'print' | 'ebook';

const NO_BOXES = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right', 'left-top', 'right-top']
  .map(b => `@${b}{content:none;border:0;background:none}`).join('');
const plainPage = (name: string) => ['', ':left', ':right'].map(s => `@page ${name}${s}{${NO_BOXES}}`).join('');
const F = ':root .book .fm';
const FRONT_CSS =
  plainPage('front') + plainPage('halftitle') +
  '.book>.fm{page:front;break-after:page}' +
  '.book>.cover{page:halftitle;break-before:right}' +
  '.book>.cover p{visibility:hidden}' +   // 반표제지: 제목만 보이게(자리는 그대로 → 한 쪽 유지)
  `${F} p{text-indent:0;text-align:center}` +
  `${F}-title{text-align:center;padding-top:35mm}` +
  `${F} .fm-t{font-size:2em;line-height:1.3;margin:0 0 .6em;border:0;background:none;color:inherit}` +
  `${F} .fm-sub{font-size:1.1em;margin:0 0 3em}` +
  `${F} .fm-imprint{margin-top:40mm;font-size:.9em}` +
  `${F}-colophon{font-size:.8em;padding-top:60mm}` +
  `${F}-colophon p{text-align:left}${F}-colophon .fm-c-title{font-weight:700;font-size:1.2em}` +
  `${F}-colophon dl{display:grid;grid-template-columns:max-content 1fr;gap:.3em 1.2em;margin:1.2em 0}${F}-colophon dt{color:#666}${F}-colophon dd{margin:0}` +
  `${F}-colophon .fm-c-note{margin-top:1.2em;color:#666}` +
  `${F} .toc-head{border:0;background:none;padding:0;margin:0 0 1.2em;font-size:1.4em;color:inherit}` +
  `${F} .toc ol{list-style:none;padding:0;margin:0}` +
  `${F} .toc a,${F} .toc .toc-a{display:flex;gap:.6em;color:inherit;text-decoration:none}` +
  `${F} .toc-t{flex:1}${F} .toc-1{font-weight:700;margin-top:.7em}${F} .toc-2{padding-left:1.5em}${F} .toc-part{font-weight:800;margin-top:1.4em}`;

// e-book 앞표지(lib/cover.ts ebookCoverHtml): 이름 있는 쪽 ecover(여백 0·머리 칸 없음)에 판 전체를 채움.
// 높이는 쪽 높이 - 2px(반올림으로 넘쳐 빈 쪽이 생기지 않게). 앞부분 쪽처럼 쪽 번호를 세지 않음(OUTPUT_POST_CSS)
const EC = ':root .book .ecover';
const ecoverCss = (h: number) =>
  ['', ':left', ':right'].map(s => `@page ecover${s}{margin:0;${NO_BOXES}}`).join('') +
  `.book>.ecover{page:ecover;break-after:page}` +
  `${EC}{position:relative;height:calc(${h}mm - 2px);margin:0;padding:0;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;text-align:center;color:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
  `${EC} .ec-img{position:absolute;left:0;top:0;width:100%;height:100%;max-width:none;object-fit:cover;margin:0;border:0}` +
  `${EC} .ec-head{position:relative;margin:${Math.round(h * 0.18)}mm 15mm 0}` +
  `${EC}.ec-has-img .ec-head,${EC}.ec-has-img .ec-imprint{background:rgba(0,0,0,.45);padding:6mm}` +
  `${EC} .ec-t{font-family:"Noto Serif KR","Nanum Myeongjo",serif;font-size:2.4em;line-height:1.3;font-weight:700}` +
  `${EC} .ec-sub{font-size:1.2em;margin-top:5mm;line-height:1.5}` +
  `${EC} .ec-author{font-size:1.1em;margin-top:14mm}` +
  `${EC} .ec-imprint{position:relative;margin:0 15mm 15mm;font-size:.9em;letter-spacing:.1em}`;

// 쪽 나누기가 끝난 뒤 iframe 문서에 넣는 CSS (Paged.js는 자기 .pagedjs_* 클래스·:has()를 겨냥한 작성자 규칙을 버리므로
// buildOutputHtml 안에 넣으면 사라짐). 요소의 counter-reset은 Chrome에서 다음 쪽으로 이어지지 않으므로,
// 앞부분 쪽과 반표제지 앞 빈 쪽은 세지 않음 → 반표제지 = 1, 본문 첫 장 = 2(본문만 그린 미리보기와 같음).
// 반표제지 앞 빈 쪽은 MEMO 칸·쪽 번호를 숨김(본문 안의 빈 쪽은 그대로).
export const OUTPUT_POST_CSS =
  '.pagedjs_page.pagedjs_front_page,.pagedjs_page.pagedjs_ecover_page,.pagedjs_page.pagedjs_blank_page:has(+ .pagedjs_halftitle_page){counter-increment:none!important}' +
  '.pagedjs_page.pagedjs_blank_page:has(+ .pagedjs_halftitle_page) .pagedjs_margin{visibility:hidden}';

/** 출력 문서: (e-book이면 표지) + 앞부분 + 본문 + (인쇄용이면 재단 여백·재단선·끝 빈 쪽) */
export function buildOutputHtml(bodyHtml: string, o: { mode: OutputMode; book: BookInfo; headings: Heading[]; sizeMm: { w: number; h: number }; bleedMm: number; padBlank: number; ebookCover?: string }): string {
  const print = o.mode === 'print';
  // Paged.js 0.4.3은 bleed를 size와 같은 @page 규칙에 둘 때만 적용함. 빈 쪽은 인라인 style이 아니라 스타일시트 규칙으로만 나뉨
  const css = (print ? '' : ecoverCss(o.sizeMm.h)) + FRONT_CSS + (print ? `@page{size:${o.sizeMm.w}mm ${o.sizeMm.h}mm;bleed:${o.bleedMm}mm;marks:crop}.pad-blank{break-before:page}` : '');
  const front = (print ? '' : o.ebookCover || '') + frontMatterHtml(o.book, o.headings);
  const pad = print ? '<div class="pad-blank">&nbsp;</div>'.repeat(Math.max(0, o.padBlank | 0)) : '';
  const re = /<main class="book[^"]*">/;
  if (!re.test(bodyHtml)) throw new Error('출력 문서를 만들 수 없습니다: 본문 HTML에서 <main class="book…"> not found');
  let h = bodyHtml.replace(re, m => m + front);
  const e = h.lastIndexOf('</main>');
  if (e >= 0) h = h.slice(0, e) + pad + h.slice(e);
  const s = h.indexOf('</head>');
  return s < 0 ? h : h.slice(0, s) + `<style>${css}</style>` + h.slice(s);
}

// 키 순서와 무관한 JSON
const stable = (v: unknown): string => {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
};

/** 미리보기를 그린 조건(템플릿·판형·디자인·고정·패키지 판·책). 다르면 그린 결과(쪽수·목차 쪽 번호)를 쓰지 않음 */
export function layoutKey(s: { tpl: string; size: string; theme: string; pins: object; pkgVersion: number | null; bookId: string | null; accent?: string; inks?: number; spot?: string; keys?: { title: string; band: string }[] }): string {
  // 포인트 색은 있을 때만, 도수는 1·2도일 때만(2도면 별색도) 키에 넣음 → 없거나 4도면 이전 키와 같음
  const { accent, inks, spot, keys, ...rest } = s;
  const k: Record<string, unknown> = { ...rest };
  if (accent !== undefined) k.accent = accent;
  if (keys && keys.length) k.keys = keys;
  if (inks === 1 || inks === 2) { k.inks = inks; if (inks === 2 && spot !== undefined) k.spot = spot; }
  return stable(k);
}

/** 저장 창에 뜨는 파일 이름(확장자 제외): 책 제목 + 종류. 파일 이름에 못 쓰는 글자는 _ */
const FILE_KIND: Record<string, string> = { print: '_인쇄용', ebook: '_전자책', cover: '_표지' };
export function outputFileName(title: unknown, mode: string): string {
  const base = String(title ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/\.+$/, '') || 'book';
  return base + (FILE_KIND[mode] ?? '');
}

/** 인쇄용 쪽수 요약. body = 총 쪽 - 앞부분 - 보충 빈 쪽, ok = 미리보기 본문 쪽수와 같은지 */
export function printSummary(r: { total: number; front: number; pad: number; bodyPreview: number; unit?: number }) {
  const body = r.total - r.front - r.pad, unit = r.unit && r.unit > 1 ? r.unit : 1;
  const unitOk = r.total % unit === 0;
  return { front: r.front, body, pad: r.pad, total: r.total, ok: body === r.bodyPreview, unitOk,
    text: `앞부분 ${r.front}쪽 + 본문 ${body}쪽 + 빈 쪽 ${r.pad}쪽 = 총 ${r.total}쪽` + (unitOk ? '' : ` (총 쪽수가 ${unit}쪽 단위가 아닙니다. 빈 쪽 보충이 제대로 되지 않았습니다)`) };
}
