// PDF 원고 쪽마다 이미지 그리기 명령을 찾아 쪽 위 상자와 JPEG를 만든다(브라우저 전용, pdf.js 3.11.174).
import { keepImage, type Box, type PageImage } from '@/lib/pdffigures';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Extracted = PageImage & { blob: Blob; w: number; h: number; thumb: string }; // w,h = 줄인 뒤 크기, thumb = 작은 dataURL
export type ExtractFail = { page: number; key: string; reason: string };

const MAX_SIDE = 2400;
const THUMB_SIDE = 160;
const QUALITY = 0.9;
const OBJ_TIMEOUT = 15000;

type M = [number, number, number, number, number, number];
const ID: M = [1, 0, 0, 1, 0, 0];
// pdf.js Util.transform과 같음: m1 · m2
const mul = (m1: number[], m2: number[]): M => [
  m1[0] * m2[0] + m1[2] * m2[1], m1[1] * m2[0] + m1[3] * m2[1],
  m1[0] * m2[2] + m1[2] * m2[3], m1[1] * m2[2] + m1[3] * m2[3],
  m1[0] * m2[4] + m1[2] * m2[5] + m1[4], m1[1] * m2[4] + m1[3] * m2[5] + m1[5]];

// 이미지는 현재 행렬 아래 단위 정사각형에 그려짐 → 네 모서리를 기기 좌표로 → 쪽 비율 상자
function boxOf(ctm: M, vp: any): Box {
  const m = mul(vp.transform, ctm);
  const xs: number[] = [], ys: number[] = [];
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    xs.push(m[0] * u + m[2] * v + m[4]); ys.push(m[1] * u + m[3] * v + m[5]);
  }
  const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(vp.width, Math.max(...xs));
  const y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(vp.height, Math.max(...ys));
  return { x: x0 / vp.width, y: y0 / vp.height, w: Math.max(0, x1 - x0) / vp.width, h: Math.max(0, y1 - y0) / vp.height };
}

// 이미지 객체 받기(아직 안 풀렸을 수 있어 콜백형, 너무 오래 걸리면 실패)
function getObj(page: any, name: string): Promise<any> {
  const store = name.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('이미지 객체를 받지 못함')), OBJ_TIMEOUT);
    try { store.get(name, (o: any) => { clearTimeout(t); ok(o); }); }
    catch (e) { clearTimeout(t); fail(e); }
  });
}

// 원래 크기 캔버스에 그리기: bitmap 또는 data+kind(1 = 1비트 회색, 2 = RGB, 3 = RGBA)
function drawSource(obj: any, cv: HTMLCanvasElement): void {
  const w = obj.width, h = obj.height;
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  if (obj.bitmap) { ctx.clearRect(0, 0, w, h); ctx.drawImage(obj.bitmap, 0, 0); return; }
  const src: Uint8Array | Uint8ClampedArray | undefined = obj.data;
  if (!src) throw new Error('이미지 데이터 없음');
  const id = ctx.createImageData(w, h), d = id.data;
  if (obj.kind === 3) d.set(src.subarray(0, w * h * 4));
  else if (obj.kind === 2) {
    for (let i = 0, j = 0, n = w * h; i < n; i++, j += 3) { d[i * 4] = src[j]; d[i * 4 + 1] = src[j + 1]; d[i * 4 + 2] = src[j + 2]; d[i * 4 + 3] = 255; }
  } else if (obj.kind === 1) {
    const rowBytes = (w + 7) >> 3; // pdf.js: 비트 1 = 흰색
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = src[y * rowBytes + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0, o = (y * w + x) * 4;
      d[o] = d[o + 1] = d[o + 2] = v; d[o + 3] = 255;
    }
  } else throw new Error('모르는 이미지 형식 ' + obj.kind);
  ctx.putImageData(id, 0, 0);
}

function scaled(src: HTMLCanvasElement, out: HTMLCanvasElement, maxSide: number): { w: number; h: number } {
  const k = Math.min(1, maxSide / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * k)), h = Math.max(1, Math.round(src.height * k));
  out.width = w; out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // 투명 부분은 흰 바탕(JPEG)
  ctx.drawImage(src, 0, 0, w, h);
  return { w, h };
}

const toJpeg = (cv: HTMLCanvasElement) => new Promise<Blob>((ok, fail) =>
  cv.toBlob(b => (b ? ok(b) : fail(new Error('JPEG로 만들지 못함'))), 'image/jpeg', QUALITY));

export async function extractImages(pdf: any, onProgress: (page: number, total: number) => void, onFail?: (f: ExtractFail) => void): Promise<Extracted[]> {
  const lib = (window as any).pdfjsLib, OPS = lib.OPS;
  const out: Extracted[] = [];
  const done = new Map<string, Extracted>(); // 같은 객체가 여러 쪽에 반복되면 한 번만 풀기
  const srcCv = document.createElement('canvas'), outCv = document.createElement('canvas'), thCv = document.createElement('canvas');
  const total = pdf.numPages;
  for (let p = 1; p <= total; p++) {
    onProgress(p, total);
    const page = await pdf.getPage(p);
    try {
      const vp = page.getViewport({ scale: 1 });
      const { fnArray, argsArray } = await page.getOperatorList();
      const pageSeen = new Map<string, Extracted>();
      let ctm: M = ID; const stack: M[] = []; let inline = 0;
      for (let i = 0; i < fnArray.length; i++) {
        const fn = fnArray[i], args = argsArray[i];
        if (fn === OPS.save) stack.push(ctm);
        else if (fn === OPS.restore) ctm = stack.pop() ?? ID;
        else if (fn === OPS.transform) ctm = mul(ctm, args);
        else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(args?.[0]) && args[0].length === 6) ctm = mul(ctm, args[0]); }
        else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ID;
        else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject) {
          const isInline = fn === OPS.paintInlineImageXObject;
          const key = isInline ? `inline-p${p}-${inline++}` : String(args[0]);
          const box = boxOf(ctm, vp);
          const pxW = isInline ? args[0]?.width : args[1], pxH = isInline ? args[0]?.height : args[2];
          const base: PageImage = { page: p, key, box, pxW: pxW ?? 0, pxH: pxH ?? 0 };
          // 같은 쪽에 같은 이미지를 두 번 그린 경우: 하나만 남기고 상자는 큰 쪽
          const dup = pageSeen.get(key);
          if (dup) { if (box.w * box.h > dup.box.w * dup.box.h) dup.box = box; continue; }
          const prev = done.get(key);
          // 반복 감지 주의: pdf.js는 둘째 쪽부터 공용 이름(g_…)을 쓰므로 첫 등장은 반복으로 안 잡힘. 미리보기의 '빼기'가 마지막 보루.
          if (prev) { const e = { ...prev, page: p, box }; out.push(e); pageSeen.set(key, e); continue; }
          // 원래 크기를 알면 먼저 거름(작은 장식은 풀지 않음)
          if (pxW && pxH && !keepImage(base)) continue;
          try {
            const obj = isInline ? args[0] : await getObj(page, key);
            if (!obj) throw new Error('빈 이미지 객체');
            const img: PageImage = { ...base, pxW: obj.width, pxH: obj.height };
            if (!keepImage(img)) continue;
            drawSource(obj, srcCv);
            const { w, h } = scaled(srcCv, outCv, MAX_SIDE);
            const blob = await toJpeg(outCv);
            scaled(outCv, thCv, THUMB_SIDE);
            const ex: Extracted = { ...img, blob, w, h, thumb: thCv.toDataURL('image/jpeg', 0.8) };
            done.set(key, ex); out.push(ex); pageSeen.set(key, ex);
          } catch (e: any) {
            onFail?.({ page: p, key, reason: e?.message || String(e) });
          } finally {
            srcCv.width = srcCv.height = 0; // 큰 원래 크기 캔버스 메모리 놓기
          }
        }
      }
    } finally {
      page.cleanup();
    }
  }
  return out;
}
