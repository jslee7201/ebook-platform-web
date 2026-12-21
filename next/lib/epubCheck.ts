// EPUB 자체 점검(앱 안에서 바로)과 압축. EPUBCheck 같은 외부 도구를 대신하진 않고, 흔한 실수만 잡음
import JSZip from 'jszip';
import { unesc, type EpubFiles } from './epub.ts';

export type CheckItem = { name: string; ok: boolean; level: 'error' | 'warn'; detail?: string };

const MAX_BYTES = 100 * 1024 * 1024;
const enc = new TextEncoder();
const str = (d: string | Uint8Array) => typeof d === 'string' ? d : new TextDecoder().decode(d);
const size = (d: string | Uint8Array) => typeof d === 'string' ? enc.encode(d).length : d.length;
const isXmlLike = (p: string) => /\.(xhtml|opf|ncx)$/.test(p) || p === 'META-INF/container.xml';
const list = (xs: string[], max = 8) => xs.slice(0, max).join(', ') + (xs.length > max ? ` 외 ${xs.length - max}개` : '');

/** 참조 경로를 파일 위치(from) 기준으로 풀어 EPUB 안 절대 경로로. 검사 대상이 아니면 null */
function resolveRef(from: string, ref: string): string | null {
  const r = unesc(ref).trim();
  if (!r || r.startsWith('#') || /^(mailto|data|tel|javascript):/i.test(r)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('//')) return null;   // 원격(http 등)은 따로 막음
  const path = r.split('#')[0].split('?')[0];
  if (!path) return null;
  let dec = path;
  try { dec = decodeURIComponent(path); } catch { /* 그대로 */ }
  const parts = (dec.startsWith('/') ? [] : from.split('/').slice(0, -1)).concat(dec.split('/'));
  const out: string[] = [];
  for (const p of parts) { if (p === '' || p === '.') continue; if (p === '..') out.pop(); else out.push(p); }
  return out.join('/');
}

type Manifest = { id: string; href: string; type: string; props: string };
function manifestOf(opf: string): Manifest[] {
  const out: Manifest[] = [];
  for (const m of opf.matchAll(/<item\b([^>]*)>/g)) {
    const a = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(m[1])?.[1] ?? '';
    out.push({ id: a('id'), href: unesc(a('href')), type: a('media-type'), props: a('properties') });
  }
  return out;
}

export function checkEpub(files: EpubFiles, o: { missingImages: string[]; isXml: (s: string) => boolean }): CheckItem[] {
  const byPath = new Map(files.map(f => [f.path, f.data]));
  const text = (p: string) => { const d = byPath.get(p); return d === undefined ? '' : str(d); };
  const xhtmls = files.filter(f => f.path.endsWith('.xhtml'));
  const opf = text('OEBPS/package.opf');
  const manifest = manifestOf(opf);
  const items: CheckItem[] = [];
  const add = (name: string, bad: string[], level: 'error' | 'warn', okMsg?: string) =>
    items.push(bad.length ? { name, ok: false, level, detail: list(bad) } : { name, ok: true, level, ...(okMsg ? { detail: okMsg } : {}) });

  // 1. mimetype
  const first = files[0];
  add('mimetype 첫 파일', first && first.path === 'mimetype' && typeof first.data === 'string' && first.data === 'application/epub+zip' ? [] : ['mimetype이 첫 파일이 아니거나 내용이 다릅니다'], 'error');

  // 2. XML
  add('올바른 XML', files.filter(f => isXmlLike(f.path) && !o.isXml(str(f.data))).map(f => f.path), 'error');

  // 3. manifest 파일
  add('manifest 파일 모두 있음', !opf ? ['OEBPS/package.opf 없음'] : manifest.map(m => 'OEBPS/' + m.href).filter(p => !byPath.has(p)), 'error');

  // 4. 참조
  const badRefs: string[] = [];
  for (const f of xhtmls) {
    const html = str(f.data);
    for (const m of html.matchAll(/\s(?:src|href)="([^"]*)"/g)) {
      const t = resolveRef(f.path, m[1]);
      if (t !== null && !byPath.has(t)) badRefs.push(`${f.path} → ${t}`);
    }
  }
  const navNcx = text('OEBPS/toc.ncx');
  for (const m of navNcx.matchAll(/<content\s+src="([^"]*)"/g)) {
    const t = resolveRef('OEBPS/toc.ncx', m[1]);
    if (t !== null && !byPath.has(t)) badRefs.push(`OEBPS/toc.ncx → ${t}`);
  }
  add('없는 파일 참조 없음', [...new Set(badRefs)], 'error');

  // 5. 차례
  const nav = text('OEBPS/nav.xhtml');
  const toc = /<nav\b[^>]*epub:type="toc"[^>]*>([\s\S]*?)<\/nav>/.exec(nav)?.[1] ?? '';
  const tocBad: string[] = [];
  if (!nav) tocBad.push('nav.xhtml 없음');
  else if (!/<a\b[^>]*href=/.test(toc)) tocBad.push('차례 항목이 없습니다');
  if (!navNcx) tocBad.push('toc.ncx 없음');
  add('차례', tocBad, 'error');

  // 6. 언어
  const langBad: string[] = [];
  if (!/<dc:language>\s*[A-Za-z]{2,3}(-[A-Za-z0-9]+)*\s*<\/dc:language>/.test(opf)) langBad.push('OPF dc:language');
  for (const f of xhtmls) if (!/<html\b[^>]*\slang="[^"]+"/.test(str(f.data))) langBad.push(f.path);
  add('언어 표시', langBad, 'error');

  // 7. 표지 (없어도 만들 수는 있어 경고)
  const cover = manifest.find(m => /\bcover-image\b/.test(m.props));
  add('표지', cover && byPath.has('OEBPS/' + cover.href) ? [] : ['표지 그림 없음'], 'warn');

  // 8. 그림 대체 글
  const altBad: string[] = [];
  for (const f of xhtmls) for (const m of str(f.data).matchAll(/<img\b[^>]*>/g)) {
    const alt = /\salt="([^"]*)"/.exec(m[0]);
    if (!alt || !alt[1].trim()) altBad.push(f.path.replace(/^OEBPS\//, ''));
  }
  add('그림 대체 글', [...new Set(altBad)], 'warn');

  // 9. 제목 단계 (아래로 내려갈 때 한 단계씩만)
  const headBad: string[] = [];
  for (const f of xhtmls) {
    let prev = 0;
    for (const m of str(f.data).matchAll(/<h([1-6])\b/g)) {
      const lv = +m[1];
      if (prev && lv > prev + 1) { headBad.push(`${f.path.replace(/^OEBPS\//, '')} (h${prev}→h${lv})`); break; }
      prev = lv;
    }
  }
  add('제목 단계', headBad, 'warn');

  // 10. 접근성 메타
  const need = ['schema:accessMode', 'schema:accessModeSufficient', 'schema:accessibilityFeature', 'schema:accessibilityHazard', 'schema:accessibilitySummary'];
  add('접근성 메타데이터', need.filter(k => !opf.includes(`property="${k}"`)), 'warn');

  // 11. 빠진 그림
  add('빠진 그림 파일', o.missingImages, 'error');

  // 12. 전체 크기
  const total = files.reduce((s, f) => s + size(f.data), 0);
  items.push(total > MAX_BYTES
    ? { name: '전체 크기', ok: false, level: 'warn', detail: `${(total / 1048576).toFixed(1)}MB (100MB 초과)` }
    : { name: '전체 크기', ok: true, level: 'warn', detail: `${(total / 1048576).toFixed(1)}MB` });

  // 13. 그림 형식
  add('그림 형식', manifest.filter(m => m.type === 'application/octet-stream').map(m => m.href), 'error');

  // 14. 원격 자원 (EPUBCheck RSC-006): 그림·동영상·CSS를 바깥 주소에서 불러오면 안 됨. 바깥 링크(<a href>)는 괜찮음
  const remoteBad: string[] = [];
  for (const f of xhtmls) {
    const s = str(f.data);
    if (/\s(?:src|data|poster)="(?:https?:)?\/\//i.test(s) || /<link\b[^>]*\shref="(?:https?:)?\/\//i.test(s)) remoteBad.push(f.path.replace(/^OEBPS\//, ''));
  }
  for (const f of files.filter(x => x.path.endsWith('.css'))) {
    const s = str(f.data);
    if (/url\(\s*['"]?\s*(?:https?:)?\/\//i.test(s) || /@import\b/i.test(s)) remoteBad.push(f.path.replace(/^OEBPS\//, ''));
  }
  add('원격 자원', remoteBad, 'error');

  // 15. 중복 id: 한 파일 안에서 id는 하나씩
  const dupBad: string[] = [];
  for (const f of xhtmls) {
    const seen = new Set<string>(), dup = new Set<string>();
    for (const m of str(f.data).matchAll(/\sid="([^"]*)"/g)) { if (seen.has(m[1])) dup.add(m[1]); seen.add(m[1]); }
    for (const id of dup) dupBad.push(`${f.path.replace(/^OEBPS\//, '')} (#${id})`);
  }
  add('중복 id', dupBad, 'error');

  // 16. 저자 정보: 서점 납품에는 dc:creator가 필요(책 정보의 저자 표기)
  add('저자 정보', /<dc:creator\b[^>]*>\s*\S/.test(opf) ? [] : ['저자(dc:creator)가 없습니다. 책 정보에서 저자 표기를 채우세요'], 'warn');

  return items;
}

/** mimetype은 첫 항목·무압축(STORE), 나머지는 DEFLATE. 폴더 항목은 만들지 않음 */
export async function zipEpub(files: EpubFiles): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.path, f.data, { compression: f.path === 'mimetype' ? 'STORE' : 'DEFLATE', createFolders: false });
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });
}
