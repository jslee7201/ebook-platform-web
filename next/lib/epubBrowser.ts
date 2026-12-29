// EPUB 만들기의 브라우저 전용 부분: HTML→XHTML 정규화, XML 검사, canvas 표지, 내려받기
import { authorLines } from './people.ts';
import { accentOf, type CoverInfo } from './cover.ts';

const XHTML_NS = /^(<[^\s>/]+)\s+xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/;

/** 블록 HTML 조각 → 올바른 XML 조각(xmlns 없음). &nbsp;·<br>·<img> 같은 HTML 표기를 XML로 바꿈 */
export function toXhtml(html: string): string {
  const doc = new DOMParser().parseFromString('<!DOCTYPE html><html><body>' + html + '</body></html>', 'text/html');
  const ser = new XMLSerializer();
  // XMLSerializer는 위 단계 요소마다 xmlns(XHTML)를 붙임 → EPUB 문서의 <html>이 이미 가지고 있으니 뺌
  return [...doc.body.childNodes].map(n => ser.serializeToString(n).replace(XHTML_NS, '$1')).join('');
}

/** 올바른 XML이면 true */
export function isXml(s: string): boolean {
  const doc = new DOMParser().parseFromString(s, 'application/xhtml+xml');
  return doc.getElementsByTagName('parsererror').length === 0;
}

const W = 1600, H = 2400, PAD = 120, TEXT_W = 1360;
const FONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';

/** 폭에 맞게 줄 나누기: 띄어쓰기에서 먼저 끊고, 한 낱말이 너무 길면 글자 단위로 */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      const t = line + word;
      if (ctx.measureText(t).width <= width) { line = t; continue; }
      if (line.trim()) { lines.push(line.trim()); line = ''; }
      const w = word.trimStart();
      if (ctx.measureText(w).width <= width) { line = w; continue; }
      for (const ch of w) {
        if (ctx.measureText(line + ch).width > width && line) { lines.push(line); line = ''; }
        line += ch;
      }
    }
    if (line.trim()) lines.push(line.trim());
  }
  return lines;
}

/** 이미지를 영역에 꽉 차게(cover-fit, 가운데 기준 자름) */
function drawCoverFit(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

/** 서점용 앞표지 1600×2400 JPEG(품질 0.9). 표지 색 바탕 + (있으면) 위 60%에 그림 + 제목·부제·저자·출판사.
 *  그림을 못 불러오면 글자만 있는 표지(imageFailed: true) */
export async function drawCover(c: CoverInfo): Promise<{ bytes: Uint8Array; imageFailed: boolean }> {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('표지를 그릴 수 없습니다(canvas 없음)');
  ctx.fillStyle = accentOf(c.accent);
  ctx.fillRect(0, 0, W, H);

  let img: ImageBitmap | null = null, imageFailed = false;
  if (c.imageUrl) {
    try {
      const r = await fetch(c.imageUrl);
      if (!r.ok) throw new Error(String(r.status));
      img = await createImageBitmap(await r.blob());   // fetch→blob으로 그려 canvas 오염을 피함
    } catch { imageFailed = true; }
  }
  const imgH = Math.round(H * 0.6);
  if (img) { drawCoverFit(ctx, img, 0, 0, W, imgH); img.close(); }

  // 글자: 제목 110 굵게, 부제 56, 저자 52, 출판사 44(아래쪽). 자리가 모자라면 함께 줄임
  const has = (s?: string) => !!s && s.trim() !== '';
  const top = img ? imgH + 100 : Math.round(H * 0.25);
  const imprintY = H - PAD;
  const room = imprintY - 44 - 80 - top;
  const layout = (k: number) => {
    const parts: { lines: string[]; size: number; bold: boolean; gapBefore: number }[] = [];
    const add = (text: string | undefined, size: number, bold: boolean, gapBefore: number) => {
      if (!has(text)) return;
      ctx.font = `${bold ? 'bold ' : ''}${Math.round(size * k)}px ${FONT}`;
      parts.push({ lines: wrap(ctx, text!.trim(), TEXT_W), size: Math.round(size * k), bold, gapBefore: Math.round(gapBefore * k) });
    };
    add(c.title, 110, true, 0);
    add(c.subtitle, 56, false, 50);
    authorLines(c.author_line ?? '').forEach((l, i) => add(l, 52, false, i ? 10 : 80));
    const height = parts.reduce((s, p) => s + p.gapBefore + p.lines.length * p.size * 1.25, 0);
    return { parts, height };
  };
  let k = 1, lay = layout(k);
  while (lay.height > room && k > 0.5) { k -= 0.05; lay = layout(k); }

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let y = top;
  for (const p of lay.parts) {
    y += p.gapBefore;
    ctx.font = `${p.bold ? 'bold ' : ''}${p.size}px ${FONT}`;
    for (const line of p.lines) { ctx.fillText(line, PAD, y); y += p.size * 1.25; }
  }
  if (has(c.imprint)) {
    ctx.font = `44px ${FONT}`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(c.imprint!.trim(), PAD, imprintY);
  }

  const blob = await new Promise<Blob>((ok, bad) => canvas.toBlob(b => (b ? ok(b) : bad(new Error('표지 JPEG를 만들지 못했습니다'))), 'image/jpeg', 0.9));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), imageFailed };
}

/** 바이트를 파일로 내려받기 */
export function download(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/epub+zip' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
