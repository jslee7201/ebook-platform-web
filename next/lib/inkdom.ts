// 렌더가 끝난 문서(Paged.js iframe)에 도수 색 규칙을 적용 — DOM 함수.
import { figureRisk, isInkColor, mapColor, maskIconColor, type Ink } from './ink.ts';

export type InkResult = { changed: number; residual: { what: string; value: string }[] };
export type FigureRisk = { no: string; caption: string; status: 'suspect' | 'ok' | 'unreadable' };

const COLOR_PROPS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color', 'column-rule-color'];
const SVG_PROPS = ['fill', 'stroke', 'stop-color'];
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

type Rec = { el: Element; props: [string, string][]; pseudos: { ps: string; props: [string, string][]; icon: boolean }[] };

export function applyInk(doc: Document, ink: Ink): InkResult {
  const out: InkResult = { changed: 0, residual: [] };
  if (ink.inks === 4) return out;
  const win = doc.defaultView;
  if (!win || !doc.body) return out;
  const seen = new Set<string>();
  const addResidual = (what: string, key: string, value: string) => {
    const k = key + '|' + value; // 전체 값으로 중복 판정, 표시만 줄임
    if (out.residual.length >= MAX_RESIDUAL || seen.has(k)) return;
    seen.add(k);
    out.residual.push({ what, value: value.length > 120 ? value.slice(0, 120) + '…' : value });
  };
  // 값이 색이면 [속성, 현재값]으로 모은다(쓰기 없음). 도수 안 색은 제외.
  const need = (cs: CSSStyleDeclaration, prop: string, list: [string, string][]) => {
    const cur = cs.getPropertyValue(prop);
    if (!cur || cur === 'none' || !drawn(cs, prop) || isInkColor(cur, ink)) return;
    list.push([prop, cur]);
  };

  // --- 읽기 단계: 쓰기 없이 계산 색만 수집 ---
  const recs: Rec[] = [];
  const bodyEls = [doc.body as Element, ...Array.from(doc.body.querySelectorAll('*'))];
  for (const el of bodyEls) {
    if (/^(style|script|link|meta|title)$/i.test(el.tagName)) continue;
    const isSvg = el.namespaceURI === SVG_NS;
    const cs = win.getComputedStyle(el);
    const rec: Rec = { el, props: [], pseudos: [] };
    if (isSvg) { need(cs, 'color', rec.props); for (const p of SVG_PROPS) need(cs, p, rec.props); }
    else for (const p of COLOR_PROPS) need(cs, p, rec.props);
    const bgi = cs.getPropertyValue('background-image');
    if (hasGraphic(bgi)) addResidual(describe(el) + ' background-image', 'background-image', bgi);
    if (!isSvg) {
      for (const ps of PSEUDOS) {
        if (ps === '::marker') { if (cs.getPropertyValue('display') !== 'list-item') continue; }
        const pcs = win.getComputedStyle(el, ps);
        if (ps !== '::marker') { const ct = pcs.getPropertyValue('content'); if (!ct || ct === 'none' || ct === 'normal') continue; }
        const pp: [string, string][] = [];
        for (const p of ps === '::marker' ? ['color'] : COLOR_PROPS) need(pcs, p, pp);
        const mask = pcs.getPropertyValue('mask-image') || pcs.getPropertyValue('-webkit-mask-image');
        if (pp.length) rec.pseudos.push({ ps, props: pp, icon: /url\(/i.test(mask) });
        const pbg = pcs.getPropertyValue('background-image');
        if (hasGraphic(pbg)) addResidual(describe(el, ps) + ' background-image', 'background-image', pbg);
      }
    }
    if (rec.props.length || rec.pseudos.length) recs.push(rec);
  }

  // --- 쓰기 단계 ---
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

  for (const rec of recs) {
    const el = rec.el;
    for (const [prop, cur] of rec.props) {
      const v = mapColor(cur, ink);
      if (v) { (el as HTMLElement).style.setProperty(prop, v, 'important'); out.changed++; if (!isInkColor(v, ink)) addResidual(describe(el) + ' ' + prop, prop, v); }
      else addResidual(describe(el) + ' ' + prop, prop, cur); // oklch·lab·color-mix·url(#…) 등 읽지 못한 색
    }
    for (const { ps, props, icon } of rec.pseudos) {
      const decl: string[] = [];
      for (const [prop, cur] of props) {
        const v = (icon && prop === 'background-color' && maskIconColor(ink)) || mapColor(cur, ink);
        if (v) { decl.push(`${prop}:${v}!important`); out.changed++; }
        else addResidual(describe(el, ps) + ' ' + prop, prop, cur);
      }
      if (!decl.length) continue;
      let idx = el.getAttribute('data-ink-i');
      if (!idx) { idx = String(nextIdx++); el.setAttribute('data-ink-i', idx); }
      const sel = `[data-ink-i="${idx}"][data-ink-i="${idx}"]${ps}`; // 특이도 보강
      const prev = rules.get(sel);
      const merged = new Map<string, string>();
      for (const dd of (prev ? prev.split(';') : []).concat(decl)) { const k = dd.split(':')[0]; if (k) merged.set(k, dd); }
      rules.set(sel, [...merged.values()].join(';'));
    }
  }

  const lines = [
    '*,*::before,*::after{box-shadow:none!important;text-shadow:none!important}',
    'figure img{filter:grayscale(1)!important}', // 기존 filter가 있으면 덮어씀(단순함 우선)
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

// 그림 로드·캔버스는 살아 있는 최상위 document에서(있으면). iframe 문서가 다시 그려져(srcdoc 교체) 옛 문서가
// browsing context를 잃어도 검사가 끝까지 됨. 그림 목록은 검사 시작 때 동기적으로 모아 둠.
function hostDoc(doc: Document): Document {
  return typeof document !== 'undefined' ? document : doc;
}

function loadImage(doc: Document, src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const im = doc.createElement('img');
    if (cors) im.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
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

async function checkImage(doc: Document, img: HTMLImageElement): Promise<FigureRisk['status']> {
  const src = img.currentSrc || img.src;
  try {
    const host = hostDoc(doc);
    const im = src ? await loadImage(host, src, true) : null;
    if (!im || im.naturalWidth <= 0) return 'unreadable';
    const k = Math.min(1, 200 / Math.max(im.naturalWidth, im.naturalHeight));
    const w = Math.max(1, Math.round(im.naturalWidth * k));
    const h = Math.max(1, Math.round(im.naturalHeight * k));
    const cv = host.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return 'unreadable';
    ctx.drawImage(im, 0, 0, w, h);
    return figureRisk(ctx.getImageData(0, 0, w, h).data).suspect ? 'suspect' : 'ok';
  } catch { return 'unreadable'; } // 오염된 캔버스(SecurityError) 등
}

export async function figureRisks(doc: Document): Promise<FigureRisk[]> {
  const items: { no: string; caption: string; imgs: HTMLImageElement[] }[] = [];
  const done = new Set<string>();
  Array.from(doc.querySelectorAll('figure')).forEach((f, i) => {
    const imgs = Array.from(f.querySelectorAll('img'));
    if (!imgs.length) return;
    let no = figureNo(f);
    if (no === '?') no = '?' + i;
    if (done.has(no)) return; // 쪽을 넘어 쪼개진 조각 중복 방지
    done.add(no);
    const cap = f.querySelector('figcaption');
    let caption = (cap?.textContent || '').trim();
    const label = (cap?.querySelector('b')?.textContent || '').trim();
    if (label && caption.startsWith(label)) caption = caption.slice(label.length).trim();
    items.push({ no, caption, imgs });
  });
  const out: FigureRisk[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      let status: FigureRisk['status'] = 'ok';
      for (const img of items[i].imgs) {
        const st = await checkImage(doc, img);
        if (st === 'suspect' || (st === 'unreadable' && status === 'ok')) status = st;
      }
      out[i] = { no: items[i].no, caption: items[i].caption, status };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
  return out;
}
