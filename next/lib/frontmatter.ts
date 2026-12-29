// 앞부분(속표지·판권면·목차) HTML (순수 함수, 테스트 대상 — collectHeadings만 DOM을 읽음)
// 목차 쪽 번호는 본문 미리보기(앞부분 없이 그린 것)의 쪽 번호. 출력 문서는 반표제지에서 쪽 번호를 1로 다시 세므로 같은 번호가 됨.

import { authorLines } from './people.ts';
export type Heading = { level: 1 | 2; text: string; page: number; id: string | null; part?: true };
export type BookInfo = { title: string; subtitle?: string; author_line?: string; imprint?: string; isbn?: string; colophon?: Record<string, string>; lang: 'ko' | 'en' };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const has = (s: unknown) => typeof s === 'string' && s.trim() !== '';

/** 차례 줄 글자: 부 쪽·번호 표식(data-label)이 있는 장은 '1장 제목', 아니면 제목만 */
export function headingText(chapNo: string, title: string, prefixed: boolean): string {
  const no = chapNo.trim();
  return prefixed && no ? `${no} ${title}` : title;
}

/** 미리보기 iframe 문서에서 장 제목(h1)·절 제목(h2)과 그 쪽 번호. 쪽에서 갈라져 이어진 조각(data-split-from)은 세지 않음 */
export function collectHeadings(doc: Document): Heading[] {
  const out: Heading[] = [];
  doc.querySelectorAll('.pagedjs_page').forEach(pg => {
    const page = Number(pg.getAttribute('data-page-number')) || 0;
    pg.querySelectorAll('.chap-open h1, .flow > h2').forEach(el => {
      if (el.hasAttribute('data-split-from')) return;
      if (el.tagName === 'H1') {
        const head = el.closest('.chap-open');
        if (head?.hasAttribute('data-split-from')) return;
        const c = el.cloneNode(true) as Element; c.querySelectorAll('.by').forEach(x => x.remove());   // 장 저자 표기는 빼고 제목만
        const title = (c.textContent || '').trim();
        if (head?.classList.contains('part-open')) {   // 부 쪽: '1부 원인' (부 접두가 없으면 제목만)
          out.push({ level: 1, text: headingText(head.querySelector('.chap-no')?.textContent || '', title, true), page, id: el.id || head.id || null, part: true });
          return;
        }
        const marked = !!head?.hasAttribute('data-label');   // 장 나누기를 거친 번호 있는 장만 '1장 ' 접두
        out.push({ level: 1, text: headingText(head?.querySelector('.chap-no')?.textContent || '', title, marked), page, id: el.id || head?.id || null });
      } else {
        if (el.classList.contains('refs-head')) return;
        out.push({ level: 2, text: (el.textContent || '').trim(), page, id: el.id || null });
      }
    });
  });
  return out;
}

/** 목차: 항목마다 제목·쪽 번호, id가 있으면 문서 안 링크 */
export function tocHtml(hs: Heading[], lang: 'ko' | 'en'): string {
  const li = hs.map(h => {
    const inner = `<span class="toc-t">${esc(h.text)}</span><span class="toc-p">${h.page}</span>`;
    return `<li class="toc-${h.level}${h.part ? ' toc-part' : ''}">${h.id ? `<a href="#${esc(h.id)}">${inner}</a>` : `<span class="toc-a">${inner}</span>`}</li>`;
  }).join('');
  return `<nav class="toc"><h2 class="toc-head">${lang === 'en' ? 'Contents' : '차례'}</h2><ol>${li}</ol></nav>`;
}

// 판권면 칸 순서와 이름 (copyright_note는 이름 없이 글만)
const COLO: { key: string; ko: string; en: string }[] = [
  { key: 'edition', ko: '판', en: 'Edition' },
  { key: 'printing', ko: '쇄', en: 'Printing' },
  { key: 'published_on', ko: '발행일', en: 'Published' },
  { key: 'publisher_person', ko: '발행인', en: 'Publisher' },
  { key: 'imprint_name', ko: '펴낸곳', en: 'Imprint' },
  { key: 'registration', ko: '출판 등록', en: 'Registration' },
  { key: 'address', ko: '주소', en: 'Address' },
  { key: 'contact', ko: '전화·이메일', en: 'Contact' },
  { key: 'price', ko: '정가', en: 'Price' },
];

function colophonHtml(b: BookInfo): string {
  const c = b.colophon || {}, en = b.lang === 'en';
  const val = (k: string) => (k === 'imprint_name' && !has(c[k]) ? b.imprint : c[k]);   // 펴낸곳이 비면 임프린트 이름
  const rows = COLO.filter(f => has(val(f.key))).map(f => `<dt>${en ? f.en : f.ko}</dt><dd>${esc(val(f.key))}</dd>`);
  if (has(b.isbn)) rows.push(`<dt>ISBN</dt><dd>${esc(b.isbn)}</dd>`);
  const head = `<p class="fm-c-title">${esc(b.title)}</p>` + (has(b.author_line) ? `<p class="fm-c-author">${authorLines(b.author_line as string).map(esc).join('<br/>')}</p>` : '');
  return `<section class="fm fm-colophon">${head}${rows.length ? `<dl>${rows.join('')}</dl>` : ''}${has(c.copyright_note) ? `<p class="fm-c-note">${esc(c.copyright_note)}</p>` : ''}</section>`;
}

/** 속표지 + 판권면(값이 있는 칸만, ISBN) + 목차. 모든 사용자 글은 이스케이프 */
export function frontMatterHtml(b: BookInfo, hs: Heading[]): string {
  const title = `<section class="fm fm-title"><h1 class="fm-t">${esc(b.title)}</h1>` +
    (has(b.subtitle) ? `<p class="fm-sub">${esc(b.subtitle)}</p>` : '') +
    (has(b.author_line) ? `<p class="fm-author">${authorLines(b.author_line as string).map(esc).join('<br/>')}</p>` : '') +
    (has(b.imprint) ? `<p class="fm-imprint">${esc(b.imprint)}</p>` : '') + '</section>';
  return title + colophonHtml(b) + `<section class="fm fm-toc">${tocHtml(hs, b.lang)}</section>`;
}

/** 출력 문서에서 반표제지(section.cover)보다 앞에 있는 쪽 수(e-book 표지·앞부분·Paged.js가 넣은 빈 쪽 포함) */
export function countFrontPages(doc: Document): number {
  const pages = [...doc.querySelectorAll('.pagedjs_page')];
  const i = pages.findIndex(p => p.querySelector('section.cover'));
  return i < 0 ? 0 : i;
}
