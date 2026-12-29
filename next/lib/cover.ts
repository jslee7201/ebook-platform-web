// 표지 펼침면(뒤표지 + 책등 + 앞표지, 사방 재단 여백)과 e-book 앞표지 HTML (순수 함수, 테스트 대상)
// Paged.js 0.4.3: 재단 여백은 @page size에 포함(bleed 속성 없음), 판은 한 장짜리 컨테이너 안에 mm 절대 위치로 배치.
// 컨테이너 높이는 쪽 높이보다 2px 작게 — 반올림으로 쪽이 넘쳐 두 쪽이 되는 것을 막음(모자란 2px는 아래 재단 여백 안이라 잘려 나감).

import { authorLines } from './people.ts';
import type { CoverGeometry } from './pod.ts';
import type { BookInfo } from './frontmatter.ts';

export type CoverInfo = BookInfo & { back_text?: string; accent?: string; imageUrl?: string };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const has = (s: unknown) => typeof s === 'string' && s.trim() !== '';
const r1 = (n: number) => Math.round(n * 10) / 10;

/** 표지 색: #hex, 색 이름, rgb()/rgba()만 받음(그 밖은 CSS를 깨뜨릴 수 있어 기본색) */
export const DEFAULT_ACCENT = '#8a5a44';
export function accentOf(a?: string): string {
  const s = String(a ?? '').trim();
  return /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\([\d\s.,%]+\))$/.test(s) ? s : DEFAULT_ACCENT;
}

const SERIF = '"Noto Serif KR","Nanum Myeongjo",serif';
const SANS = '"Noto Sans KR",sans-serif';

/** 소개 글: 빈 줄로 문단, 줄바꿈은 <br> */
function paras(s: string): string {
  return s.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).map(p => `<div class="cv-p">${esc(p).replace(/\n/g, '<br>')}</div>`).join('');
}

/** 앞표지 글자(제목·부제·저자 표기·출판사) */
function frontText(c: CoverInfo, k: string): string {
  return `<div class="${k}-head"><div class="${k}-t">${esc(c.title)}</div>` +
    (has(c.subtitle) ? `<div class="${k}-sub">${esc(c.subtitle)}</div>` : '') +
    (has(c.author_line) ? `<div class="${k}-author">${authorLines(c.author_line as string).map(esc).join('<br/>')}</div>` : '') + '</div>' +
    (has(c.imprint) ? `<div class="${k}-imprint">${esc(c.imprint)}</div>` : '');
}

/** 표지 펼침면 한 쪽 문서. 책등이 6mm 미만이면 책등 글자를 넣지 않음(spineText: false) */
export function buildCoverHtml(c: CoverInfo, g: CoverGeometry, fontLink: string): { html: string; spineText: boolean } {
  const acc = accentOf(c.accent), b = g.bleedMm, pad = 15;   // 재단선 안쪽 글자 여백(mm)
  const frontW = r1(g.widthMm - g.frontX);
  const spineText = g.spineMm >= 6;
  // 책등 글자 크기: 책등 폭에 맞춰 줄임(6mm → 2.4mm, 최대 4.5mm)
  const sf = r1(Math.min(4.5, Math.max(2.4, (g.spineMm - 1.2) * 0.5)));
  const css =
    `@page{size:${g.widthMm}mm ${g.heightMm}mm;margin:0}` +
    'html,body{margin:0;padding:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    `.cv{position:relative;width:100%;height:calc(${g.heightMm}mm - 2px);overflow:hidden;font-family:${SANS};color:#fff;background:${acc}}` +
    '.cv>div{position:absolute;top:0;height:100%;overflow:hidden}' +
    `.cv-back{padding:${b + pad + 5}mm ${pad}mm ${b + pad}mm ${b + pad}mm;font-size:10pt;line-height:1.75;font-family:${SERIF}}` +
    '.cv-p{margin:0 0 .8em}' +
    `.cv-isbn{position:absolute;left:${b + pad}mm;bottom:${b + pad}mm;font-family:${SANS};font-size:9pt;letter-spacing:.05em}` +
    '.cv-spine{display:flex;align-items:center;justify-content:center}' +
    (spineText ? `.cv-sp{writing-mode:vertical-rl;font-size:${sf}mm;line-height:1;white-space:nowrap;display:flex;gap:${r1(sf * 2)}mm;align-items:center;max-height:${r1(g.heightMm - 2 * b - 2 * pad)}mm;overflow:hidden}.cv-sp-t{font-family:${SERIF};font-weight:700}` : '') +
    '.cv-front{display:flex;flex-direction:column;justify-content:space-between;text-align:center}' +
    `.cv-img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;margin:0;max-width:none}` +
    `.cf-head{position:relative;margin:${b + pad + 20}mm ${b + pad}mm 0 ${pad}mm;padding:${c.imageUrl ? '8mm 6mm' : '0'};${c.imageUrl ? 'background:rgba(0,0,0,.45);' : ''}}` +
    `.cf-t{font-family:${SERIF};font-size:26pt;line-height:1.3;font-weight:700}` +
    '.cf-sub{font-size:13pt;margin-top:5mm;line-height:1.5}' +
    `.cf-author{font-size:12pt;margin-top:${c.imageUrl ? 8 : 18}mm}` +
    `.cf-imprint{position:relative;margin:0 ${b + pad}mm ${b + pad}mm ${pad}mm;font-size:10pt;letter-spacing:.1em;${c.imageUrl ? 'background:rgba(0,0,0,.45);padding:2mm 4mm;align-self:center;' : ''}}`;
  const spine = spineText
    ? `<div class="cv-sp"><span class="cv-sp-t">${esc(c.title)}</span>` +
      (has(c.author_line) ? `<span>${esc(c.author_line)}</span>` : '') + (has(c.imprint) ? `<span>${esc(c.imprint)}</span>` : '') + '</div>'
    : '';
  const back = (has(c.back_text) ? paras(c.back_text as string) : '') + (has(c.isbn) ? `<div class="cv-isbn">ISBN ${esc(c.isbn)}</div>` : '');
  const front = (c.imageUrl ? `<img class="cv-img" src="${esc(c.imageUrl)}" alt="">` : '') + frontText(c, 'cf');
  const body =
    `<div class="cv">` +
    `<div class="cv-back" style="left:0mm;width:${g.spineX}mm">${back}</div>` +
    `<div class="cv-spine" style="left:${g.spineX}mm;width:${g.spineMm}mm">${spine}</div>` +
    `<div class="cv-front" style="left:${g.frontX}mm;width:${frontW}mm">${front}</div>` +
    '</div>';
  const html = `<!doctype html><html lang="${c.lang === 'en' ? 'en' : 'ko'}"><head><meta charset="utf-8">${fontLink || ''}<style>${css}</style></head><body>${body}</body></html>`;
  return { html, spineText };
}

/** e-book 앞표지 한 쪽: 쪽 크기·여백 0은 buildOutputHtml의 CSS(.ecover = 이름 있는 쪽 ecover)가 정함 */
export function ebookCoverHtml(c: CoverInfo): string {
  const acc = accentOf(c.accent);
  return `<section class="ecover${c.imageUrl ? ' ec-has-img' : ''}" style="background:${acc}">` +
    (c.imageUrl ? `<img class="ec-img" src="${esc(c.imageUrl)}" alt="">` : '') + frontText(c, 'ec') + '</section>';
}
