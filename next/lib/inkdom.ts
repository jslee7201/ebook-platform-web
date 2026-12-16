// 렌더가 끝난 문서(Paged.js iframe)에 도수 색 규칙을 적용 — DOM 함수.
import { figureRisk, isInkColor, mapColor, type Ink } from './ink.ts';

export type InkResult = { changed: number; residual: { what: string; value: string }[] };
export type FigureRisk = { no: string; caption: string; status: 'suspect' | 'ok' | 'unreadable' };

const COLOR_PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color', 'column-rule-color'];
const SVG_PROPS = ['fill', 'stroke'];
const PSEUDOS = ['::before', '::after', '::marker'];
const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_RESIDUAL = 50;
const STYLE_ID = '__inkpost';

// 해당 색 속성이 실제로 그려지는지(테두리 없는데 색만 있는 경우는 건드리지 않음)
function drawn(cs: CSSStyleDeclaration, prop: string): boolean {
  const px = (v: string) => parseFloat(v) > 0;
  const m = /^border-(top|right|bottom|left)-color$/.exec(prop);
  if (m) return cs.getPropertyValue(`border-${m[1]}-style`) !== 'none' && cs.getPropertyValue(`border-${m[1]}-style`) !== 'hidden' && px(cs.getPropertyValue(`border-${m[1]}-width`));
  if (prop === 'outline-color') return cs.getPropertyValue('outline-style') !== 'none' && px(cs.getPropertyValue('outline-width'));
  if (prop === 'text-decoration-color') return cs.getPropertyValue('text-decoration-line') !== 'none';
  if (prop === 'column-rule-color') return cs.getPropertyValue('column-rule-style') !== 'none' && px(cs.getPropertyValue('column-rule-width'));
  return true;
}

function describe(el: Element, pseudo = ''): string {
  const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(c => '.' + c).join('') : '';
  return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls + pseudo;
}

function hasGraphic(bg: string): boolean {
  return /gradient\(|url\(/i.test(bg);
}

export function applyInk(doc: Document, ink: Ink): InkResult {
  const out: InkResult = { changed: 0, residual: [] };
  if (ink.inks === 4) return out;
  const win = doc.defaultView;
  if (!win) return out;
  const seen = new Set<string>();
  const addResidual = (what: string, key: string, value: string) => {
    const k = key + '|' + value;
    if (out.residual.length >= MAX_RESIDUAL || seen.has(k)) return;
    seen.add(k);
    out.residual.push({ what, value });
  };

  // 기존 가상 요소 규칙 보존(두 번 불러도 같은 결과): 선택자 → 본문
  const rules = new Map<string, string>();
  const old = doc.getElementById(STYLE_ID);
  if (old && old.textContent) {
    for (const line of old.textContent.split('\n')) {
      const i = line.indexOf('{');
      if (i > 0 && line.startsWith('[data-ink-i') && line.endsWith('}')) rules.set(line.slice(0, i), line.slice(i + 1, -1));
    }
  }
  let nextIdx = 1;
  doc.querySelectorAll('[data-ink-i]').forEach(e => { nextIdx = Math.max(nextIdx, Number(e.getAttribute('data-ink-i')) + 1 || 1); });

  const all = doc.querySelectorAll('*');
  for (let n = 0; n < all.length; n++) {
    const el = all[n];
    if (el.closest('head') || /^(style|script|link|meta|title)$/i.test(el.tagName)) continue;
    const isSvg = el.namespaceURI === SVG_NS;
    const cs = win.getComputedStyle(el);
    const props = isSvg ? [...COLOR_PROPS.slice(0, 1), ...SVG_PROPS] : COLOR_PROPS;
    for (const prop of props) {
      const cur = cs.getPropertyValue(prop);
      if (!cur || !drawn(cs, prop) || isInkColor(cur, ink)) continue;
      const v = mapColor(cur, ink);
      if (!v) continue;
      (el as HTMLElement).style.setProperty(prop, v, 'important');
      out.changed++;
      if (!isInkColor(v, ink)) addResidual(describe(el) + ' ' + prop, prop, v);
    }
    const bgi = cs.getPropertyValue('background-image');
    if (hasGraphic(bgi)) addResidual(describe(el) + ' background-image', 'background-image', bgi.slice(0, 120));

    if (isSvg) continue;
    for (const ps of PSEUDOS) {
      const pcs = win.getComputedStyle(el, ps);
      const content = pcs.getPropertyValue('content');
      if (ps === '::marker') { if (cs.getPropertyValue('display') !== 'list-item') continue; }
      else if (!content || content === 'none' || content === 'normal') continue;
      const decl: string[] = [];
      for (const prop of ps === '::marker' ? ['color'] : COLOR_PROPS) {
        const cur = pcs.getPropertyValue(prop);
        if (!cur || !drawn(pcs, prop) || isInkColor(cur, ink)) continue;
        const v = mapColor(cur, ink);
        if (!v) continue;
        decl.push(`${prop}:${v}!important`);
        out.changed++;
      }
      if (decl.length) {
        let idx = el.getAttribute('data-ink-i');
        if (!idx) { idx = String(nextIdx++); el.setAttribute('data-ink-i', idx); }
        const sel = `[data-ink-i="${idx}"]${ps}`;
        const prev = rules.get(sel);
        // 같은 속성은 새 값이 이긴다
        const merged = new Map<string, string>();
        for (const d of (prev ? prev.split(';') : []).concat(decl)) { const k = d.split(':')[0]; if (k) merged.set(k, d); }
        rules.set(sel, [...merged.values()].join(';'));
      }
      const pbg = pcs.getPropertyValue('background-image');
      if (hasGraphic(pbg)) addResidual(describe(el, ps) + ' background-image', 'background-image', pbg.slice(0, 120));
      for (const prop of ps === '::marker' ? ['color'] : COLOR_PROPS) {
        const cur = pcs.getPropertyValue(prop);
        if (!cur || !drawn(pcs, prop)) continue;
        const v = mapColor(cur, ink);
        const fin = isInkColor(cur, ink) ? cur : v;
        if (fin && !isInkColor(fin, ink)) addResidual(describe(el, ps) + ' ' + prop, prop, fin);
      }
    }
  }

  // 가상 요소 규칙·그림 흑백·그림자 제거 스타일시트
  const lines = [
    '*,*::before,*::after{box-shadow:none!important;text-shadow:none!important}',
    'figure img{filter:grayscale(1)!important}',
  ];
  rules.forEach((body, sel) => lines.push(`${sel}{${body}}`));
  let st = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!st) {
    st = doc.createElement('style');
    st.id = STYLE_ID;
    (doc.head || doc.documentElement).appendChild(st);
  }
  st.textContent = lines.join('\n');
  return out;
}

function loadImage(doc: Document, src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const im = doc.createElement('img');
    if (cors) im.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 15000);
    im.onload = () => { clearTimeout(timer); resolve(im); };
    im.onerror = () => { clearTimeout(timer); resolve(null); };
    im.src = src;
  });
}

// 그림 번호: 엔진이 붙이는 figure id="fig-<번호>"(pkgbuild.js). 없으면 캡션 <b> 라벨 숫자.
function figureNo(f: Element): string {
  if (f.id.startsWith('fig-')) return f.id.slice(4);
  const b = f.querySelector('figcaption b');
  return (b?.textContent || '').replace(/[^\d.\-A-Za-z]/g, '') || '?';
}

export async function figureRisks(doc: Document): Promise<FigureRisk[]> {
  const out: FigureRisk[] = [];
  const done = new Set<string>();
  const figs = Array.from(doc.querySelectorAll('figure'));
  for (const f of figs) {
    const imgs = Array.from(f.querySelectorAll('img'));
    if (!imgs.length) continue;
    const no = figureNo(f);
    if (done.has(no)) continue; // 쪽을 넘어 쪼개진 조각 중복 방지
    done.add(no);
    const cap = f.querySelector('figcaption');
    let caption = (cap?.textContent || '').trim();
    const label = (cap?.querySelector('b')?.textContent || '').trim();
    if (label && caption.startsWith(label)) caption = caption.slice(label.length).trim();
    let status: FigureRisk['status'] = 'ok';
    for (const img of imgs) {
      const src = img.currentSrc || img.src;
      let st: FigureRisk['status'] = 'unreadable';
      try {
        const im = src ? await loadImage(doc, src, true) : null;
        if (im && im.naturalWidth > 0) {
          const k = 200 / Math.max(im.naturalWidth, im.naturalHeight);
          const w = Math.max(1, Math.round(im.naturalWidth * Math.min(1, k)));
          const h = Math.max(1, Math.round(im.naturalHeight * Math.min(1, k)));
          const cv = doc.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.drawImage(im, 0, 0, w, h);
            st = figureRisk(ctx.getImageData(0, 0, w, h).data).suspect ? 'suspect' : 'ok';
          }
        }
      } catch { st = 'unreadable'; } // 오염된 캔버스(SecurityError) 등
      if (st === 'suspect' || (st === 'unreadable' && status === 'ok')) status = st;
    }
    out.push({ no, caption, status });
  }
  return out;
}
